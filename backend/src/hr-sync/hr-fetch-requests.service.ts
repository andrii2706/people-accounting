import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { loadEnv } from '../config/env.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type { HrFetchRequestView } from '../shared/interfaces/hr-sync.interface.js';
import { User } from '../users/user.entity.js';
import { HrSyncFetchRequest } from './entities/hr-sync-fetch-request.entity.js';
import { HrSyncSettings } from './entities/hr-sync-settings.entity.js';
import {
  HR_FETCH_APPROVAL_DAYS,
  HR_FETCH_NOT_LOCKED,
  HR_FETCH_OWN_REQUEST,
  HR_FETCH_REQUEST_DECIDED,
  HR_FETCH_REQUEST_EXISTS,
  HR_FETCH_REQUEST_ROWS,
} from './hr-sync.constants.js';
import type { HrFetchDecisionDto, HrFetchRequestDto } from './hr-sync.dto.js';
import { approvalExpiry, approvalValid, canDecide, requestOpen, shownStatus } from './utils/hr-fetch.utils.js';

const REQUEST_NOT_FOUND = 'Запит не знайдено';

/**
 * The repeat fetches of 1C: the data are taken once per legal entity; to take them again the responsible person
 * asks (with a reason), the director of the legal entity (or the main administrator) approves or rejects.
 * An approval permits exactly one fetch within HR_FETCH_APPROVAL_DAYS days. Everything is in the audit journal;
 * the logs and the e-mail carry no names and no reason — ids and a link only.
 */
@Injectable()
export class HrFetchRequestsService {
  private readonly env = loadEnv();
  private readonly log = new Logger('HrFetchRequests');

  constructor(
    @InjectRepository(HrSyncFetchRequest) private readonly requests: Repository<HrSyncFetchRequest>,
    @InjectRepository(HrSyncSettings) private readonly settings: Repository<HrSyncSettings>,
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** The requests of a legal entity, newest first. */
  async list(legalEntityId: string, user: AuthUser, now = new Date()): Promise<HrFetchRequestView[]> {
    const rows = await this.requests.find({
      where: { legalEntityId },
      order: { requestedAt: 'DESC' },
      take: HR_FETCH_REQUEST_ROWS,
    });
    return rows.map((r) => this.toView(r, user, now));
  }

  /** The requests that still matter for the next fetch: waiting or approved. */
  open(legalEntityId: string): Promise<HrSyncFetchRequest[]> {
    return this.requests.find({ where: { legalEntityId, status: In(['PENDING', 'APPROVED']) } });
  }

  /** The approval that permits a fetch now, if there is one. */
  async validApproval(legalEntityId: string, now = new Date()): Promise<HrSyncFetchRequest | null> {
    const rows = await this.requests.find({ where: { legalEntityId, status: 'APPROVED' } });
    return rows.find((r) => approvalValid(r, now)) ?? null;
  }

  /** Spends an approval on a fetch; false — somebody else has just spent it. */
  async consume(request: HrSyncFetchRequest, by?: AuthUser, now = new Date()): Promise<boolean> {
    const { affected } = await this.requests.update(
      { id: request.id, status: 'APPROVED' },
      { status: 'USED', usedAt: now },
    );
    if (!affected) return false;
    await this.audit.log('hr-sync-fetch-request', request.id, 'UPDATE', { status: ['APPROVED', 'USED'] }, by);
    this.log.log(`request ${request.id} used for a fetch of ${request.legalEntityId}`);
    return true;
  }

  /**
   * «Запросити повторне отримання». A director who confirms explicitly (`confirmed`) gets his request approved
   * at once — recorded as a request he approved himself; everybody else waits for the director.
   */
  async create(legalEntityId: string, dto: HrFetchRequestDto, user: AuthUser): Promise<HrFetchRequestView> {
    const now = new Date();
    const row = await this.settings.findOneBy({ legalEntityId });
    if (!row || row.disconnected) throw new NotFoundException('Інтеграцію з 1С ще не налаштовано');
    if (!row.fetchedAt) {
      throw new ConflictException({
        message: 'Дані з 1С ще не отримували — перше отримання не потребує погодження',
        code: HR_FETCH_NOT_LOCKED,
      });
    }
    if ((await this.open(legalEntityId)).some((r) => requestOpen(r, now))) {
      throw new ConflictException({
        message: 'Запит на повторне отримання вже є — дочекайтеся рішення директора або скористайтеся погодженням',
        code: HR_FETCH_REQUEST_EXISTS,
      });
    }
    const selfApproved = user.role === 'DIRECTOR' && dto.confirmed === true;
    const saved = await this.requests.save(
      this.requests.create({
        legalEntityId,
        status: selfApproved ? 'APPROVED' : 'PENDING',
        reason: dto.reason.trim(),
        requestedById: user.id,
        requestedBy: user.fullName,
        decidedById: selfApproved ? user.id : null,
        decidedBy: selfApproved ? user.fullName : '',
        decidedAt: selfApproved ? now : null,
        decisionComment: '',
        expiresAt: selfApproved ? approvalExpiry(now) : null,
        usedAt: null,
      }),
    );
    await this.audit.log('hr-sync-fetch-request', saved.id, 'CREATE', { status: [null, saved.status] }, user);
    this.log.log(`request ${saved.id} of ${legalEntityId} by ${user.id}: ${saved.status}`);
    if (!selfApproved) await this.notifyDirectors(legalEntityId, user.id);
    return this.toView(saved, user, now);
  }

  /** The decision of the director (or the main administrator): approve — one fetch within 7 days — or reject. */
  async decide(
    legalEntityId: string,
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    dto: HrFetchDecisionDto,
    user: AuthUser,
  ): Promise<HrFetchRequestView> {
    const now = new Date();
    const request = await this.requests.findOneBy({ id: requestId, legalEntityId });
    if (!request) throw new NotFoundException(REQUEST_NOT_FOUND);
    if (request.status !== 'PENDING') {
      throw new ConflictException({ message: 'Цей запит уже розглянуто', code: HR_FETCH_REQUEST_DECIDED });
    }
    if (!canDecide(user, request)) {
      throw new ForbiddenException({
        message: 'Власний запит не можна погоджувати — це робить директор юрособи',
        code: HR_FETCH_OWN_REQUEST,
      });
    }
    const patch = {
      status: decision,
      decidedById: user.id,
      decidedBy: user.fullName,
      decidedAt: now,
      decisionComment: dto.comment?.trim() ?? '',
      expiresAt: decision === 'APPROVED' ? approvalExpiry(now) : null,
    };
    // the status is the lock: one decision even with two clicks or two deciders
    const { affected } = await this.requests.update({ id: requestId, status: 'PENDING' }, patch);
    if (!affected) {
      throw new ConflictException({ message: 'Цей запит уже розглянуто', code: HR_FETCH_REQUEST_DECIDED });
    }
    await this.audit.log('hr-sync-fetch-request', requestId, 'UPDATE', { status: ['PENDING', decision] }, user);
    this.log.log(`request ${requestId} of ${legalEntityId}: ${decision} by ${user.id}`);
    return this.toView(Object.assign(request, patch), user, now);
  }

  /**
   * The e-mail to the directors of the legal entity: only that there is a request, and the link — no reason,
   * no names (the text of the request stays in the system).
   */
  private async notifyDirectors(legalEntityId: string, requesterId: string): Promise<void> {
    try {
      const [entity, directors] = await Promise.all([
        this.entities.findOneBy({ id: legalEntityId }),
        this.users.find({ where: { legalEntityId, role: 'DIRECTOR', isActive: true, notify: true } }),
      ]);
      const to = directors.filter((d) => d.id !== requesterId).map((d) => d.email);
      if (!to.length) return;
      const name = entity?.shortName || entity?.fullName || '';
      const url = `${this.env.appUrl.replace(/\/$/, '')}/settings/legal-entities/${legalEntityId}/1c`;
      await this.notifications.sendTo(
        to,
        `${name ? `${name}: ` : ''}є запит на повторне отримання даних з 1С`,
        [
          'Добрий день!',
          '',
          `Є запит на повторне отримання даних з 1С${name ? ` (${name})` : ''}.`,
          `Дані з 1С беруться один раз; повторне отримання можливе лише з вашого погодження. Погодження дозволяє одне отримання і діє ${HR_FETCH_APPROVAL_DAYS} днів.`,
          '',
          `Переглянути запит: ${url}`,
        ].join('\n'),
      );
    } catch (err) {
      this.log.warn(`notify directors of ${legalEntityId}: ${(err as Error).message}`);
    }
  }

  private toView(r: HrSyncFetchRequest, user: AuthUser, now: Date): HrFetchRequestView {
    return {
      id: r.id,
      status: shownStatus(r, now),
      reason: r.reason,
      requestedById: r.requestedById,
      requestedBy: r.requestedBy,
      requestedAt: r.requestedAt.toISOString(),
      decidedBy: r.decidedBy,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionComment: r.decisionComment,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      usedAt: r.usedAt?.toISOString() ?? null,
      canDecide: canDecide(user, r),
    };
  }
}
