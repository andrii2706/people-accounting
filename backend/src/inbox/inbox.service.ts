import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { entityScope } from '../common/utils/entity-scope.utils.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';
import { In, IsNull, Not, Repository } from 'typeorm';
import { formatUa, todayIso } from '../common/utils/dates.utils.js';
import { deriveEmployee } from '../employees/utils/employee-view.utils.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { CHANGE_TYPE_LABELS } from '../military/dictionaries.js';
import { fullName } from '../military/employee-format.js';
import { notificationDeadline } from '../military/military-logic.js';
import { OrganizationService } from '../organization/organization.service.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import type { InboxItem, InboxView } from '../shared/interfaces/inbox.interface.js';
import { InboxRead } from './inbox-read.entity.js';
import { INBOX_DEADLINE_CODES } from './inbox.constants.js';
import { INBOX_KIND_ORDER } from './inbox.constants.js';
import { INBOX_LEVEL_ORDER, INBOX_QUOTA_ENDS_DAYS } from './inbox.constants.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { entityQuota, quotaStanding } from '../legal-entities/utils/quota.utils.js';
import { addDays } from '../common/utils/dates.utils.js';
import { HrSyncFetchRequest } from '../hr-sync/entities/hr-sync-fetch-request.entity.js';
import { canDecide } from '../hr-sync/utils/hr-fetch.utils.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { VtoVehicle } from '../vto/entities/vto-vehicle.entity.js';
import { disposalReminderMessage, pendingDisposals } from '../vto/utils/vto-disposal.utils.js';

/**
 * In-app notifications about employees: deadlines, unreported changes for the TCK, problems in the card —
 * about the reservation quota of the legal entity (exceeded, the decision ends) and — for the director and the
 * main administrator — about the requests for a repeat fetch of 1C that wait for their decision.
 * They are computed from the current data (the same checks as the warnings in the card), so they disappear
 * by themselves once the data is fixed; only the «read» mark of each user is stored.
 */
@Injectable()
export class InboxService {
  constructor(
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectRepository(EmployeeChange) private readonly changes: Repository<EmployeeChange>,
    @InjectRepository(InboxRead) private readonly reads: Repository<InboxRead>,
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    private readonly org: OrganizationService,
    @InjectRepository(HrSyncFetchRequest) private readonly fetchRequests: Repository<HrSyncFetchRequest>,
    @Optional() @InjectRepository(VtoVehicle) private readonly vtoVehicles?: Repository<VtoVehicle>,
    @Optional() @InjectRepository(OutgoingLetter) private readonly vtoLetters?: Repository<OutgoingLetter>,
  ) {}

  /** Notifications about the employees of the user's legal entity (the main administrator — of all). */
  async list(user: AuthUser, date: IsoDate = todayIso()): Promise<InboxView> {
    const userId = user.id;
    // an account without a legal entity (a director who has not added his yet) has nothing to be notified about
    if (user.role !== 'ADMIN' && !user.legalEntityId) return { items: [], unread: 0, date };
    const items = await this.compute(date, entityScope(user), user);
    const read = new Set(
      (await this.reads.find({ where: { userId, key: In(items.map((i) => i.key)) }, select: { key: true } })).map(
        (r) => r.key,
      ),
    );
    for (const item of items) item.read = read.has(item.key);
    items.sort(
      (a, b) =>
        Number(a.read) - Number(b.read) ||
        INBOX_LEVEL_ORDER[a.level] - INBOX_LEVEL_ORDER[b.level] ||
        INBOX_KIND_ORDER[a.kind] - INBOX_KIND_ORDER[b.kind] ||
        a.employeeName.localeCompare(b.employeeName, 'uk'),
    );
    return { items, unread: items.filter((i) => !i.read).length, date };
  }

  async markRead(userId: string, keys: string[]): Promise<void> {
    const unique = [...new Set(keys)].filter((k) => k.length <= 200);
    if (!unique.length) return;
    await this.reads
      .createQueryBuilder()
      .insert()
      .values(unique.map((key) => ({ userId, key })))
      .orIgnore()
      .execute();
  }

  /** Marks everything current as read and forgets marks of notifications that no longer exist. */
  async markAllRead(user: AuthUser): Promise<void> {
    const userId = user.id;
    if (user.role !== 'ADMIN' && !user.legalEntityId) return;
    const keys = (await this.compute(todayIso(), entityScope(user), user)).map((i) => i.key);
    await this.reads.delete(keys.length ? { userId, key: Not(In(keys)) } : { userId });
    await this.markRead(userId, keys);
  }

  private async compute(date: IsoDate, scope: Scope, user: AuthUser): Promise<InboxItem[]> {
    const [org, employees, pending, entities] = await Promise.all([
      this.org.get(),
      this.employees.find({ where: scope ? { legalEntityId: scope } : {}, relations: { militaryDocuments: true } }),
      this.changes.find({
        where: { letterId: IsNull(), skipped: false, ...(scope ? { employee: { legalEntityId: scope } } : {}) },
        relations: { employee: true },
        order: { effectiveDate: 'ASC' },
      }),
      this.entities.find({ where: scope ? { id: scope } : {} }),
    ]);
    const items: InboxItem[] = this.quotaItems(entities, employees, date);
    items.push(...(await this.approvalItems(entities, scope, user)));
    items.push(...(await this.vtoDisposalItems(entities, scope, date)));

    for (const e of employees) {
      const d = deriveEmployee(e, date, org.alertDays);
      if (!d.employed) continue;
      for (const w of d.warnings) {
        if (w.level === 'info') continue;
        items.push({
          key: `${w.code}:${e.id}:${w.ref ?? ''}`,
          kind: INBOX_DEADLINE_CODES.has(w.code) ? 'DEADLINE' : 'CARD',
          level: w.level,
          employeeId: e.id,
          employeeName: d.fullName,
          message: w.message,
          link: 'EMPLOYEE',
          read: false,
        });
      }
    }

    for (const c of pending) {
      if (!c.employee) continue;
      const deadline = notificationDeadline(c.type, c.effectiveDate, c.employee, org.notifyDeadlineDays);
      const overdue = deadline < date;
      const what = `${CHANGE_TYPE_LABELS[c.type]} від ${formatUa(c.effectiveDate)}`;
      items.push({
        // a change that becomes overdue is a new notification
        key: `TCK:${c.id}:${overdue ? 'overdue' : 'new'}`,
        kind: 'TCK',
        level: overdue ? 'danger' : 'warning',
        employeeId: c.employee.id,
        employeeName: fullName(c.employee),
        message: overdue
          ? `Прострочено повідомлення ТЦК (${what}): строк минув ${formatUa(deadline)}. Надішліть повідомлення якнайшвидше.`
          : `Треба повідомити ТЦК (${what}) до ${formatUa(deadline)}.`,
        link: 'NOTICES',
        read: false,
      });
    }
    return items;
  }

  /**
   * The requests for a repeat fetch of 1C that this user decides (the director; the main administrator — not
   * his own). No reason and no names here — they are on the page of the integration.
   */
  private async approvalItems(entities: LegalEntity[], scope: Scope, user: AuthUser): Promise<InboxItem[]> {
    if (user.role !== 'DIRECTOR' && user.role !== 'ADMIN') return [];
    const pending = await this.fetchRequests.find({
      where: { status: 'PENDING', ...(scope ? { legalEntityId: scope } : {}) },
    });
    const names = new Map(entities.map((e) => [e.id, e.shortName || e.fullName]));
    return pending
      .filter((r) => canDecide(user, r))
      .map((r) => ({
        key: `HR_FETCH:${r.legalEntityId}:${r.id}`,
        kind: 'APPROVAL' as const,
        level: 'warning' as const,
        employeeId: '',
        employeeName: names.get(r.legalEntityId) ?? '',
        message: 'Є запит на повторне отримання даних з 1С — погодьте його або відхиліть.',
        link: 'HR_SYNC' as const,
        legalEntityId: r.legalEntityId,
        read: false,
      }));
  }

  /**
   * The vehicles taken off the books not yet reported to the TCK by a sent notice (p. 15 of the Regulation on the
   * military transport duty, within 7 days): a warning, overdue — danger. The vehicle only (brand, plate), no people.
   */
  private async vtoDisposalItems(entities: LegalEntity[], scope: Scope, date: IsoDate): Promise<InboxItem[]> {
    if (!this.vtoVehicles || !this.vtoLetters) return [];
    const [vehicles, letters] = await Promise.all([
      this.vtoVehicles.find({
        where: { disposedAt: Not(IsNull()), ...(scope ? { legalEntityId: scope } : {}) },
        select: { id: true, legalEntityId: true, type: true, brand: true, plateNumber: true, disposedAt: true },
        loadEagerRelations: false,
      }),
      this.vtoLetters.find({
        where: { type: 'VTO_DISPOSAL_NOTICE', status: 'SENT', ...(scope ? { legalEntityId: scope } : {}) },
        select: { id: true, number: true, date: true, status: true, params: true },
        loadEagerRelations: false,
      }),
    ]);
    const names = new Map(entities.map((e) => [e.id, e.shortName || e.fullName]));
    return pendingDisposals(vehicles, letters, date)
      .filter((p) => names.has(p.legalEntityId))
      .map((p) => ({
        // the term passing is a new notification
        key: `VTO_DISPOSAL:${p.vehicleId}:${p.disposedAt}:${p.overdue ? 'overdue' : 'due'}`,
        kind: 'DUTY' as const,
        level: p.overdue ? ('danger' as const) : ('warning' as const),
        employeeId: '',
        employeeName: names.get(p.legalEntityId) ?? '',
        message: disposalReminderMessage(p),
        link: 'VTO' as const,
        legalEntityId: p.legalEntityId,
        read: false,
      }));
  }

  /**
   * The reservation quota of every legal entity of the scope: exceeded (a new notification when the exceeding
   * grows) and the decision ending in 14 days. Numbers only — the names are on the quota page.
   */
  private quotaItems(entities: LegalEntity[], employees: Employee[], date: IsoDate): InboxItem[] {
    const standing = employees.map((e) => quotaStanding(e, date));
    const items: InboxItem[] = [];
    for (const entity of entities) {
      const q = entityQuota(entity, standing, date);
      const base = {
        kind: 'QUOTA' as const,
        employeeId: '',
        employeeName: entity.shortName || entity.fullName,
        link: 'QUOTA' as const,
        legalEntityId: entity.id,
        read: false,
      };
      if (q.exceeded && q.quota !== null) {
        const over = q.reservedCompany - q.quota;
        items.push({
          ...base,
          key: `QUOTA:${entity.id}:over:${over}`,
          level: 'danger',
          message: `Квоту бронювання перевищено на ${over}: місць ${q.quota}, заброньовано підприємством ${q.reservedCompany}. Перевірте бронювання або подайте документи на збільшення квоти.`,
        });
      }
      if (q.quota !== null && q.validUntil && !q.expired && q.validUntil <= addDays(date, INBOX_QUOTA_ENDS_DAYS)) {
        items.push({
          ...base,
          key: `QUOTA:${entity.id}:ends:${q.validUntil}`,
          level: 'warning',
          message: `Рішення про квоту бронювання діє до ${formatUa(q.validUntil)}. Подайте документи на продовження заздалегідь.`,
        });
      }
    }
    return items;
  }
}
