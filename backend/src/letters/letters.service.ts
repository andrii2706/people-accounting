import JSZip from 'jszip';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  type EntityManager,
  type FindOptionsWhere,
  ILike,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { formatUa, todayIso, yearOf } from '../common/utils/dates.utils.js';
import { Tck } from '../dictionaries/tck.entity.js';
import {
  buildChangeNotice,
  buildEnvelopeLabels,
  buildReconciliation,
  buildSingleNotice,
  buildInventory,
  changeNoticeInventoryItems,
  noticeItems,
} from '../documents/builders.js';
import { noticeSnapshot } from '../documents/notice-snapshot.js';
import { buildVtoDocument, vtoInventoryItems } from '../documents/vto.builder.js';
import { VtoService } from '../vto/vto.service.js';
import { VTO_NO_DISPOSAL_SNAPSHOT, VTO_NO_SNAPSHOT, VTO_NO_TCK, VTO_NO_TCK_DISPOSAL } from '../vto/vto.constants.js';
import { buildVtoDisposalNotice, vtoDisposalInventoryItems } from '../documents/vto-disposal.builder.js';
import { readDisposalSnapshot, sealDisposalSnapshot, vehicleLabel } from '../vto/utils/vto-disposal.utils.js';
import { publicLetterParams, readVtoSnapshot, sealVtoSnapshot } from '../vto/utils/vto-letter.utils.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { CHANGE_TYPE_LABELS } from '../military/dictionaries.js';
import { ChangeNotice } from './entities/change-notice.entity.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { EmployeesService } from '../employees/employees.service.js';
import { LIST_GROUPS, LIST_SECTIONS } from '../military/dictionaries.js';
import { isElectronicDocType } from '../military/employee-rules.js';
import type { ReconciliationPart } from '../shared/interfaces/document.interface.js';
import { fullName } from '../military/employee-format.js';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service.js';
import {
  EXTERNAL_NO_DOCUMENT,
  LABELS_MAX_LETTERS,
  NOTICE_REGISTRY_PAGE,
  PROOF_MAX_BYTES,
  PROOF_MIME,
  PROOF_ONLY_SENT,
  PROOFS_PER_LETTER,
} from './letters.constants.js';
import { sniff } from '../security/utils/file-safety.utils.js';
import { UploadGuardService } from '../security/upload-guard.service.js';
import { randomUUID } from 'node:crypto';
import { senderParty, tckParty } from '../documents/utils/label-party.utils.js';
import type { LabelPrintData, LabelPrintGroup } from '../shared/interfaces/label-settings.interface.js';
import { ReportsService } from '../reports/reports.service.js';
import { ListSnapshotsService } from '../reports/lists/list-snapshots.service.js';
import { StorageService } from '../storage/storage.service.js';
import { LetterSignature } from './entities/letter-signature.entity.js';
import { LetterProof } from './entities/letter-proof.entity.js';
import { OutgoingLetter } from './entities/outgoing-letter.entity.js';
import type {
  CreateChangeNoticeDto,
  CreateChangeNoticesDto,
  NoticeQueryDto,
  CreateReportLetterDto,
  CreateVtoLetterDto,
  CreateVtoDisposalLetterDto,
  LetterQueryDto,
  UpdateLetterDto,
  MarkSentDto,
  NoticeRegistryQueryDto,
  UpdateDeliveryDto,
} from './letters.dto.js';
import type { FileResult, IsoDate } from '../shared/interfaces/common.interface.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';
import { assertInScope, inScope } from '../common/utils/entity-scope.utils.js';
import type { InventoryItem, LabelParty, NoticeSnapshot } from '../shared/interfaces/document.interface.js';
import type { LetterProofSummary, MaxNumberRow, UploadedProof } from '../shared/interfaces/letter.interface.js';
import { documentMime, P7S_MIME } from '../common/constants/mime.constants.js';
import { fileNamePart } from '../common/utils/file-response.utils.js';
import { EXTRACT_FILE_NAME } from '../reports/lists/lists.constants.js';
import { sha256 } from '../common/utils/hash.utils.js';
import { LETTER_TYPE_TITLES } from './letters.constants.js';
import { employeesCount, escapeLike, noticeBatches, noticeGaps, proofFileName } from './utils/letters.utils.js';
import type { LetterParams } from '../shared/interfaces/letter.interface.js';
import { CreateExternalNoticeDto } from './letters.dto.js';
import { fieldErrors } from '../common/validators/validators.js';

@Injectable()
export class LettersService {
  constructor(
    @InjectRepository(OutgoingLetter) private readonly repo: Repository<OutgoingLetter>,
    @InjectRepository(Tck) private readonly tckRepo: Repository<Tck>,
    @InjectRepository(LetterSignature) private readonly signatureRepo: Repository<LetterSignature>,
    @InjectRepository(ChangeNotice) private readonly noticeRepo: Repository<ChangeNotice>,
    @InjectRepository(LetterProof) private readonly proofRepo: Repository<LetterProof>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly employees: EmployeesService,
    private readonly reports: ReportsService,
    private readonly legalEntities: LegalEntitiesService,
    private readonly storage: StorageService,
    private readonly listSnapshots: ListSnapshotsService,
    private readonly uploads: UploadGuardService,
    private readonly vto: VtoService,
  ) {}

  /** Notice letter for one employee (kept for the employee card and older clients). */
  async createChangeNotice(dto: CreateChangeNoticeDto, user: AuthUser) {
    const [letter] = await this.createChangeNotices(
      { employeeIds: [dto.employeeId], changeIds: dto.changeIds, date: dto.date },
      user,
      dto.number,
    );
    return letter;
  }

  /**
   * Notices for many employees: pending changes are grouped by the employee's TCK and one letter
   * is created per TCK. Each change becomes a stored notice (snapshot) linked to the letter.
   */
  async createChangeNotices(dto: CreateChangeNoticesDto, user: AuthUser, number?: string) {
    const ids = await this.dataSource.transaction(async (m) => {
      const employees = await Promise.all([...new Set(dto.employeeIds)].map((id) => this.employees.findEntity(id, m)));
      const where = {
        employeeId: In(employees.map((e) => e.id)),
        letterId: IsNull(),
        skipped: false,
        ...(dto.changeIds?.length ? { id: In(dto.changeIds) } : {}),
      };
      const changes = await m
        .getRepository(EmployeeChange)
        .find({ where, order: { effectiveDate: 'ASC', createdAt: 'ASC' } });
      if (!changes.length) throw new BadRequestException('Немає змін, про які потрібно повідомити');

      // group by legal entity (the sender) and TCK; inside a letter — employees alphabetically, changes by date
      const groups = new Map<string, Employee[]>();
      for (const e of employees) {
        if (!changes.some((c) => c.employeeId === e.id)) continue;
        const key = `${e.legalEntityId ?? 'none'}|${e.tckId ?? 'none'}`;
        groups.set(key, [...(groups.get(key) ?? []), e]);
      }

      const created: string[] = [];
      for (const [, group] of groups) {
        group.sort((a, b) => fullName(a).localeCompare(fullName(b), 'uk'));
        const groupChanges = group.flatMap((e) => changes.filter((c) => c.employeeId === e.id));
        const single = group.length === 1;
        const letter = await this.newLetter(m, {
          type: 'CHANGE_NOTICE',
          date: dto.date ?? todayIso(),
          number: groups.size === 1 ? number : undefined,
          subject: single
            ? `${LETTER_TYPE_TITLES.CHANGE_NOTICE}: ${fullName(group[0])}`
            : `${LETTER_TYPE_TITLES.CHANGE_NOTICE}: ${employeesCount(group.length)}`,
          employeeId: single ? group[0].id : null,
          tckId: group[0].tckId,
          legalEntityId: group[0].legalEntityId,
          createdById: user.id,
        });
        await m
          .getRepository(EmployeeChange)
          .update({ id: In(groupChanges.map((c) => c.id)) }, { letterId: letter.id });
        // three kinds of notices: hiring, dismissal, and one combined «зміна облікових даних» per person
        const notices = group.flatMap((e) =>
          noticeBatches(changes.filter((c) => c.employeeId === e.id)).map((batch) => ({ e, batch })),
        );
        await m
          .getRepository(ChangeNotice)
          .save(notices.map(({ e, batch }, i) => this.noticeRow(letter.id, i + 1, e, batch)));
        created.push(letter.id);
      }
      return created;
    });
    return Promise.all(ids.map((id) => this.get(id)));
  }

  /**
   * «Створити таке саме»: a new draft letter with the same notice for the same employee — a draft or one sent long
   * ago. Its changes (type, old and new value, date, grounds) are copied as new pending changes and noticed at once;
   * the text is taken from the employee card as it is now (it is a draft: it follows the card until it is sent).
   */
  async copyNotice(id: string, user: AuthUser, scope: Scope = null) {
    const notice = await this.noticeRepo.findOne({ where: { id }, relations: { letter: true } });
    if (!notice || !inScope(scope, notice.letter.legalEntityId)) {
      throw new NotFoundException('Повідомлення не знайдено');
    }
    if (!notice.employeeId) throw new BadRequestException('Працівника цього повідомлення вже немає в обліку');
    const copies = await this.dataSource.transaction(async (m) => {
      const employee = await this.employees.findEntity(notice.employeeId!, m);
      const changes = m.getRepository(EmployeeChange);
      const ofLetter = await changes.find({
        where: { letterId: notice.letterId, employeeId: employee.id },
        order: { effectiveDate: 'ASC', createdAt: 'ASC' },
      });
      // the changes of exactly this notice (a letter may hold a hire, the data changes and a dismissal of one person)
      const batch = noticeBatches(ofLetter).find((b) => b.some((c) => c.id === notice.changeId)) ?? [];
      const source: Pick<EmployeeChange, 'type' | 'oldValue' | 'newValue' | 'effectiveDate' | 'basis'>[] = batch.length
        ? batch
        : // a notice entered by hand without changes: one change of its type and date
          [{ type: notice.changeType, oldValue: '', newValue: '', effectiveDate: notice.effectiveDate, basis: '' }];
      const saved = await changes.save(
        source.map((c) =>
          changes.create({
            employeeId: employee.id,
            type: c.type,
            oldValue: c.oldValue,
            newValue: c.newValue,
            effectiveDate: c.effectiveDate,
            basis: c.basis,
            letterId: null,
            skipped: false,
            createdById: user.id,
          }),
        ),
      );
      return { employeeId: employee.id, changeIds: saved.map((c) => c.id) };
    });
    const [letter] = await this.createChangeNotices(
      { employeeIds: [copies.employeeId], changeIds: copies.changeIds },
      user,
    );
    await this.audit(letter.id, 'CREATE', { copiedFrom: [null, notice.letterId] }, user);
    return letter;
  }

  /** A notice sent before the system: stored as a sent letter with its real number, without a document. */
  async createExternalNotice(dto: CreateExternalNoticeDto, user: AuthUser) {
    const id = await this.dataSource.transaction(async (m) => {
      const employee = await this.employees.findEntity(dto.employeeId, m);
      const changes = dto.changeIds?.length
        ? await m.getRepository(EmployeeChange).find({
            where: { id: In(dto.changeIds), employeeId: employee.id, letterId: IsNull() },
            order: { effectiveDate: 'ASC' },
          })
        : [];
      if (dto.changeIds?.length && changes.length !== dto.changeIds.length) {
        throw fieldErrors([
          { field: 'changeIds', message: 'Деякі зміни вже повідомлено або вони не цього працівника' },
        ]);
      }
      const tckId = dto.tckId ?? employee.tckId;
      const letter = await this.newLetter(m, {
        type: 'CHANGE_NOTICE',
        date: dto.date,
        number: dto.number,
        subject: `${LETTER_TYPE_TITLES.CHANGE_NOTICE} (внесено вручну): ${fullName(employee)}`,
        employeeId: employee.id,
        tckId,
        legalEntityId: employee.legalEntityId,
        external: true,
        status: 'SENT',
        sentAt: new Date(`${dto.date}T12:00:00Z`),
        createdById: user.id,
      });
      if (changes.length) {
        await m.getRepository(EmployeeChange).update({ id: In(changes.map((c) => c.id)) }, { letterId: letter.id });
      }
      const snapshot = noticeSnapshot(employee, changes);
      if (dto.description?.trim()) snapshot.change = dto.description.trim();
      await m.getRepository(ChangeNotice).save(
        this.noticeRepo.create({
          letterId: letter.id,
          sequence: 1,
          employeeId: employee.id,
          changeId: changes[0]?.id ?? null,
          employeeName: fullName(employee),
          changeType: dto.changeType,
          effectiveDate: dto.effectiveDate ?? changes.at(-1)?.effectiveDate ?? dto.date,
          content: JSON.stringify(snapshot),
        }),
      );
      return letter.id;
    });
    await this.audit(id, 'CREATE', { external: [null, true], number: [null, dto.number] }, user);
    return this.get(id);
  }

  private noticeRow(letterId: string, sequence: number, employee: Employee, batch: EmployeeChange[]) {
    const combined = batch.length > 1 || (batch[0].type !== 'HIRE' && batch[0].type !== 'DISMISSAL');
    return this.noticeRepo.create({
      letterId,
      sequence,
      employeeId: employee.id,
      changeId: batch[0].id,
      employeeName: fullName(employee),
      changeType: combined ? 'DATA' : batch[0].type,
      effectiveDate: batch
        .map((c) => c.effectiveDate)
        .sort()
        .at(-1)!,
      content: JSON.stringify(noticeSnapshot(employee, batch)),
    });
  }

  /**
   * Letters created before notices were stored have no snapshot rows — build them once from
   * the current employee data, so that every notice ends up in the database.
   */
  private async ensureNotices(letter: OutgoingLetter): Promise<ChangeNotice[]> {
    const existing = await this.noticeRepo.find({ where: { letterId: letter.id }, order: { sequence: 'ASC' } });
    if (existing.length) return this.refreshDraftNotices(letter, existing);
    if (letter.type !== 'CHANGE_NOTICE') return existing;
    const changes = await this.dataSource
      .getRepository(EmployeeChange)
      .find({ where: { letterId: letter.id }, order: { effectiveDate: 'ASC', createdAt: 'ASC' } });
    const rows: ChangeNotice[] = [];
    for (const [i, c] of changes.entries()) {
      const employee = await this.employees.findEntity(c.employeeId);
      rows.push(this.noticeRow(letter.id, i + 1, employee, [c]));
    }
    return rows.length ? this.noticeRepo.save(rows) : [];
  }

  /**
   * While a letter is a draft (not sent, not frozen for signing) its notices follow the employee card: a military
   * registration document, an address or a registry number added after the letter was formed gets into the notice.
   * A sent or signed letter keeps the snapshot it was sent with.
   */
  private async refreshDraftNotices(letter: OutgoingLetter, rows: ChangeNotice[]): Promise<ChangeNotice[]> {
    if (letter.status !== 'DRAFT' || letter.documentKey || letter.external || letter.type !== 'CHANGE_NOTICE') {
      return rows;
    }
    const changes = await this.dataSource
      .getRepository(EmployeeChange)
      .find({ where: { letterId: letter.id }, order: { effectiveDate: 'ASC', createdAt: 'ASC' } });
    const employees = new Map<string, Employee | null>();
    for (const row of rows) {
      if (!row.employeeId || !row.changeId) continue;
      const batch = noticeBatches(changes.filter((c) => c.employeeId === row.employeeId)).find(
        (b) => b[0].id === row.changeId,
      );
      if (!batch) continue;
      if (!employees.has(row.employeeId)) {
        employees.set(row.employeeId, await this.employees.findEntity(row.employeeId).catch(() => null));
      }
      const employee = employees.get(row.employeeId);
      if (!employee) continue;
      const content = JSON.stringify(noticeSnapshot(employee, batch));
      const employeeName = fullName(employee);
      if (content === row.content && employeeName === row.employeeName) continue;
      await this.noticeRepo.update({ id: row.id }, { content, employeeName });
      Object.assign(row, { content, employeeName });
    }
    return rows;
  }

  /** Envelope labels (.docx) for the given letters: each legal entity — with its own label settings. */
  async labels(ids: string[], scope: Scope = null) {
    const letters = await this.labelLetters(ids, scope);
    const buffer = await buildEnvelopeLabels(await this.labelGroups(letters));
    const filename =
      letters.length === 1
        ? `Наклейка ${letters[0].number.replace(/[\\/:*?"<>|]/g, '-')}.docx`
        : `Наклейки (${letters.length}).docx`;
    return { buffer, filename };
  }

  /** The same labels for printing from the browser. */
  async labelPrintData(ids: string[], scope: Scope = null): Promise<LabelPrintData> {
    return { groups: await this.labelGroups(await this.labelLetters(ids, scope)) };
  }

  /** Letters of the scope for the labels, in the order of their numbers; all of them must exist. */
  private async labelLetters(ids: string[], scope: Scope) {
    const unique = [...new Set(ids)];
    if (!unique.length) throw new BadRequestException('Оберіть хоча б один лист');
    if (unique.length > LABELS_MAX_LETTERS) {
      throw new BadRequestException(`Не більше ${LABELS_MAX_LETTERS} листів за раз`);
    }
    const letters = await this.repo.find({
      where: { id: In(unique), ...(scope ? { legalEntityId: scope } : {}) },
      relations: { tck: true },
      order: { year: 'ASC', sequence: 'ASC' },
    });
    if (letters.length !== unique.length) throw new NotFoundException('Деякі листи не знайдено');
    return letters;
  }

  /** Sender — the legal entity of the letter, recipient — its TCK; grouped by legal entity with its settings. */
  private async labelGroups(letters: OutgoingLetter[]): Promise<LabelPrintGroup[]> {
    const groups = new Map<string, LabelPrintGroup & { sender: LabelParty }>();
    for (const letter of letters) {
      const key = letter.legalEntityId ?? '';
      let group = groups.get(key);
      if (!group) {
        const [org, settings, responsible] = await Promise.all([
          this.legalEntities.requisites(letter.legalEntityId),
          this.legalEntities.labelSettings(letter.legalEntityId),
          this.legalEntities.responsible(letter.legalEntityId),
        ]);
        group = { legalEntityId: letter.legalEntityId, settings, labels: [], sender: senderParty(org, responsible) };
        groups.set(key, group);
      }
      group.labels.push({ sender: group.sender, recipient: tckParty(letter.tck) });
    }
    return [...groups.values()].map(({ sender: _s, ...g }) => g);
  }

  /** Stored notices, optionally for one employee — the history shown in the employee card. */
  async notices(query: NoticeQueryDto, scope: Scope = null) {
    const rows = await this.noticeRepo.find({
      where: {
        ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        ...(query.letterId ? { letterId: query.letterId } : {}),
        ...(scope ? { letter: { legalEntityId: scope } } : {}),
      },
      relations: { letter: true },
      order: { createdAt: 'DESC', sequence: 'ASC' },
    });
    return this.noticeRows(rows);
  }

  /**
   * «Надіслані» on the page «Повідомлення ТЦК»: every notice of the scope, newest first, with its letter and
   * how far its delivery is proven; by the name of the employee, the state and the date of the letter.
   */
  async noticeRegistry(query: NoticeRegistryQueryDto, scope: Scope = null) {
    const letter: FindOptionsWhere<OutgoingLetter> = {
      ...(scope ? { legalEntityId: scope } : {}),
      ...(query.from && query.to
        ? { date: Between(query.from, query.to) }
        : query.from
          ? { date: MoreThanOrEqual(query.from) }
          : query.to
            ? { date: LessThanOrEqual(query.to) }
            : {}),
    };
    const byState: FindOptionsWhere<OutgoingLetter>[] =
      query.state === 'draft'
        ? [{ status: 'DRAFT' }]
        : query.state === 'sent'
          ? [{ status: 'SENT', receivedNumber: '', receivedDate: IsNull() }]
          : query.state === 'received'
            ? [
                { status: 'SENT', receivedNumber: Not('') },
                { status: 'SENT', receivedDate: Not(IsNull()) },
              ]
            : [{}];
    const name = query.q?.trim() ? { employeeName: ILike(`%${escapeLike(query.q.trim())}%`) } : {};
    const page = query.page ?? 1;
    const [rows, total] = await this.noticeRepo.findAndCount({
      where: byState.map((state) => ({ ...name, letter: { ...letter, ...state } })),
      relations: { letter: true },
      order: { createdAt: 'DESC', sequence: 'ASC' },
      skip: (page - 1) * NOTICE_REGISTRY_PAGE,
      take: NOTICE_REGISTRY_PAGE,
    });
    return { items: await this.noticeRows(rows), total, page, pageSize: NOTICE_REGISTRY_PAGE };
  }

  /** Notices with their letters for the lists (without the snapshots). */
  private async noticeRows(rows: ChangeNotice[]) {
    const letterIds = [...new Set(rows.map((r) => r.letterId))];
    const proofs = await this.proofCounts(letterIds);
    return rows.map(({ content: _c, letter, ...n }) => ({
      ...n,
      typeLabel: CHANGE_TYPE_LABELS[n.changeType],
      letter: {
        id: letter.id,
        number: letter.number,
        date: letter.date,
        status: letter.status,
        external: letter.external,
        sentAt: letter.sentAt,
        sentMethod: letter.sentMethod,
        sentTrack: letter.sentTrack,
        receivedNumber: letter.receivedNumber,
        receivedDate: letter.receivedDate,
        proofCount: proofs.get(n.letterId) ?? 0,
      },
    }));
  }

  /** One notice (Annex 4) as a separate .docx. */
  async noticeDocument(id: string, scope: Scope = null) {
    const notice = await this.noticeRepo.findOne({ where: { id }, relations: { letter: { tck: true } } });
    if (!notice || !inScope(scope, notice.letter.legalEntityId))
      throw new NotFoundException('Повідомлення не знайдено');
    await this.ensureNotices(notice.letter);
    const fresh = await this.noticeRepo.findOneBy({ id });
    if (fresh) notice.content = fresh.content;
    if (notice.letter.external) throw new BadRequestException(EXTERNAL_NO_DOCUMENT);
    const org = await this.legalEntities.requisites(notice.letter.legalEntityId);
    const responsible = await this.legalEntities.responsible(notice.letter.legalEntityId);
    const snapshot = JSON.parse(notice.content) as NoticeSnapshot;
    const ref = { number: notice.letter.number, date: notice.letter.date };
    const buffer = await buildSingleNotice({
      letter: ref,
      tck: notice.letter.tck,
      org,
      responsible,
      notice: { ...snapshot, sequence: notice.sequence, changeType: notice.changeType },
    });
    const number = ref.number.replace(/[\\/:*?"<>|]/g, '-');
    return {
      buffer,
      filename: `Повідомлення ${snapshot.lastName} (до листа ${number}).docx`,
      letterId: notice.letterId,
    };
  }

  async createReportLetter(dto: CreateReportLetterDto, user: AuthUser) {
    const tck = dto.tckId ? await this.tckRepo.findOneBy({ id: dto.tckId }) : null;
    const byTck = dto.type === 'LISTS' && !!dto.byTck;
    if (byTck && !tck) throw fieldErrors([{ field: 'tckId', message: 'Оберіть ТЦК, якому надсилається витяг' }]);
    const legalEntityId = await this.legalEntities.forDocument(dto.legalEntityId);
    // the operational report goes to the TCK of the legal entity: chosen, otherwise where most employees are
    const addressee =
      tck ?? (dto.type === 'OPERATIONAL_REPORT' ? await this.legalEntities.mainTck(legalEntityId) : null);
    // formed lists are registered as they are: their date, their legal entity
    const snapshot =
      dto.type === 'LISTS' && dto.snapshotId ? await this.listSnapshots.rowsFor(dto.snapshotId, legalEntityId) : null;
    const reportDate = snapshot?.date ?? dto.reportDate;
    const extract = !!dto.employeeIds?.length || byTck;
    // no extract to a TCK where nobody works any more (only dismissed people are registered there)
    if (extract) {
      const filter = { onlyIds: dto.employeeIds ?? undefined, tckId: byTck ? (tck?.id ?? null) : null };
      const rows = snapshot
        ? await this.reports.extractRows(snapshot.rows, reportDate, filter)
        : (await this.reports.lists(reportDate, { ...filter, groups: dto.groups ?? LIST_GROUPS, legalEntityId })).rows;
      if (!rows.length) {
        throw new BadRequestException(
          'Витяг не потрібен: на цю дату в ньому нікого немає (особи звільнені або не перебувають на обліку)',
        );
      }
    }
    const id = await this.dataSource.transaction(async (m) => {
      const letter = await this.newLetter(m, {
        legalEntityId,
        type: dto.type,
        date: dto.date ?? todayIso(),
        number: dto.number,
        subject: `${LETTER_TYPE_TITLES[dto.type]}${extract ? ' (витяг)' : ''} станом на ${formatUa(reportDate)}`,
        tckId: addressee?.id ?? null,
        params: {
          reportDate,
          groups: dto.groups ?? null,
          employeeIds: dto.employeeIds ?? null,
          ...(byTck ? { byTck: true } : {}),
          ...(snapshot ? { snapshotId: snapshot.id } : {}),
        },
        createdById: user.id,
      });
      return letter.id;
    });
    return this.get(id);
  }

  /**
   * «Відомість ВТО»: the statement on the date is made now and frozen into the letter (params.vto, encrypted; its
   * counts in params.vtoSummary) — a later change of the vehicles or of the cards never changes a statement formed. Addressed to the TCK of the settings of the
   * statement (the main TCK of the legal entity while none is chosen).
   */
  async createVtoLetter(dto: CreateVtoLetterDto, user: AuthUser) {
    const legalEntityId = await this.legalEntities.forDocument(dto.legalEntityId);
    if (!legalEntityId) {
      throw fieldErrors([{ field: 'legalEntityId', message: 'Оберіть юридичну особу' }], 'CreateVtoLetterDto');
    }
    const { snapshot, tckId } = await this.vto.statement(legalEntityId, dto.reportDate);
    if (!tckId) throw fieldErrors([{ field: 'tckId', message: VTO_NO_TCK }], 'CreateVtoLetterDto');
    const id = await this.dataSource.transaction(async (m) => {
      const letter = await this.newLetter(m, {
        legalEntityId,
        type: 'VTO_STATEMENT',
        date: dto.date ?? todayIso(),
        number: dto.number,
        subject: `${LETTER_TYPE_TITLES.VTO_STATEMENT} станом на ${formatUa(dto.reportDate)}`,
        tckId,
        params: { reportDate: dto.reportDate, ...sealVtoSnapshot(snapshot) } satisfies LetterParams,
        createdById: user.id,
      });
      return letter.id;
    });
    return this.get(id);
  }

  /**
   * «Повідомлення про відчуження» (p. 15 of the Regulation on the military transport duty, within 7 days): the
   * vehicles taken off the books are frozen into the letter (params.vtoDisposal, encrypted; the ids and the dates in
   * params.vtoDisposalRefs — the term reads them). Addressed like the statement: the TCK of its settings.
   */
  async createVtoDisposalLetter(dto: CreateVtoDisposalLetterDto, user: AuthUser) {
    const legalEntityId = await this.legalEntities.forDocument(dto.legalEntityId);
    if (!legalEntityId) {
      throw fieldErrors([{ field: 'legalEntityId', message: 'Оберіть юридичну особу' }], 'CreateVtoDisposalLetterDto');
    }
    const { snapshot, tckId } = await this.vto.disposal(legalEntityId, dto.vehicleIds);
    if (!tckId) throw fieldErrors([{ field: 'tckId', message: VTO_NO_TCK_DISPOSAL }], 'CreateVtoDisposalLetterDto');
    const title = LETTER_TYPE_TITLES.VTO_DISPOSAL_NOTICE;
    const [only] = snapshot.vehicles;
    const subject =
      snapshot.vehicles.length === 1 ? `${title}: ${vehicleLabel(only)}` : `${title} (${snapshot.vehicles.length} од.)`;
    const id = await this.dataSource.transaction(async (m) => {
      const letter = await this.newLetter(m, {
        legalEntityId,
        type: 'VTO_DISPOSAL_NOTICE',
        date: dto.date ?? todayIso(),
        number: dto.number,
        subject: subject.slice(0, 500),
        tckId,
        params: sealDisposalSnapshot(snapshot) satisfies LetterParams,
        createdById: user.id,
      });
      return letter.id;
    });
    return this.get(id);
  }

  /**
   * Next number in the yearly outgoing register of the legal entity (each legal entity keeps its own register) —
   * under an advisory lock to avoid duplicates.
   */
  private async newLetter(m: EntityManager, data: Partial<OutgoingLetter> & { date: IsoDate; number?: string }) {
    const year = yearOf(data.date);
    const entityId = data.legalEntityId ?? null;
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`letters:${entityId ?? 'none'}:${year}`]);
    const qb = m
      .getRepository(OutgoingLetter)
      .createQueryBuilder('l')
      .select('COALESCE(MAX(l.sequence), 0)', 'max')
      .where('l.year = :year', { year });
    if (entityId) qb.andWhere('l.legalEntityId = :entityId', { entityId });
    else qb.andWhere('l.legalEntityId IS NULL');
    const { max } = (await qb.getRawOne<MaxNumberRow>())!;
    const sequence = Number(max) + 1;
    const org = await this.legalEntities.requisites(data.legalEntityId ?? null);
    const number = data.number?.trim() || `${org.letterNumberPrefix}${sequence}`;
    return m
      .getRepository(OutgoingLetter)
      .save(m.getRepository(OutgoingLetter).create({ ...data, year, sequence, number }));
  }

  /** The employees the letter is about belong to the legal entity of the scope. */
  assertEmployees(ids: string[], scope: Scope): Promise<void> {
    return this.employees.assertAccessMany(ids, scope);
  }

  /** The letter belongs to the legal entity of the scope — otherwise «not found». */
  async assertAccess(id: string, scope: Scope): Promise<void> {
    if (scope === null) return;
    const l = await this.repo.findOne({ where: { id }, select: { id: true, legalEntityId: true } });
    assertInScope(scope, l?.legalEntityId, 'Лист не знайдено');
  }

  async list(query: LetterQueryDto, scope: Scope = null) {
    const qb = this.repo
      .createQueryBuilder('l')
      .leftJoinAndSelect('l.tck', 'tck')
      .leftJoinAndSelect('l.employee', 'employee')
      .orderBy('l.year', 'DESC')
      .addOrderBy('l.sequence', 'DESC');
    if (scope) qb.andWhere('l.legalEntityId = :scope', { scope });
    if (query.type) qb.andWhere('l.type = :type', { type: query.type });
    if (query.status) qb.andWhere('l.status = :status', { status: query.status });
    if (query.employeeId) {
      // single-employee letters and multi-employee letters that contain a notice for this employee
      qb.andWhere(
        '(l.employeeId = :employeeId OR EXISTS (SELECT 1 FROM change_notices n WHERE n."letterId" = l.id AND n."employeeId" = :employeeId))',
        { employeeId: query.employeeId },
      );
    }
    if (query.year) qb.andWhere('l.year = :year', { year: Number(query.year) });
    const letters = await qb.getMany();
    const proofCounts = await this.proofCounts(letters.filter((l) => l.status === 'SENT').map((l) => l.id));
    return letters.map(({ documentKey, ...l }) => ({
      ...l,
      // the statement of «Відомість ВТО» never leaves the server — only its counts
      params: publicLetterParams(l.params),
      frozen: !!documentKey,
      proofCount: proofCounts.get(l.id) ?? 0,
      employee: l.employee ? { id: l.employee.id, fullName: fullName(l.employee) } : null,
    }));
  }

  /** How many proof files each letter has (ids only are read). */
  private async proofCounts(letterIds: string[]) {
    const counts = new Map<string, number>();
    if (!letterIds.length) return counts;
    const rows = await this.proofRepo.find({
      where: { letterId: In(letterIds) },
      select: { id: true, letterId: true },
    });
    for (const r of rows) counts.set(r.letterId, (counts.get(r.letterId) ?? 0) + 1);
    return counts;
  }

  async get(id: string) {
    const letter = await this.repo.findOne({ where: { id }, relations: { tck: true, employee: true, changes: true } });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    const signatureCount = await this.signatureRepo.countBy({ letterId: id });
    const notices = await this.ensureNotices(letter);
    const proofs = await this.proofs(id);
    const { documentKey: _key, ...rest } = letter;
    return {
      ...rest,
      params: publicLetterParams(rest.params),
      frozen: !!letter.documentKey,
      signatureCount,
      proofs,
      notices: notices.map(({ content, ...n }) => {
        const snapshot = JSON.parse(content) as NoticeSnapshot;
        return {
          ...n,
          typeLabel: CHANGE_TYPE_LABELS[n.changeType],
          gaps: noticeGaps(snapshot),
          // the text of the notice as it goes to the TCK (the letter page shows it; an external one — as entered)
          items: noticeItems(snapshot),
        };
      }),
      employee: letter.employee ? { id: letter.employee.id, fullName: fullName(letter.employee) } : null,
    };
  }

  async update(id: string, dto: UpdateLetterDto) {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (letter.status === 'SENT') throw new BadRequestException('Надісланий лист змінювати не можна');
    if (letter.documentKey) {
      const changesContent = (['number', 'date', 'subject', 'tckId'] as const).some(
        (k) => dto[k] !== undefined && dto[k] !== letter[k],
      );
      if (changesContent) {
        throw new BadRequestException(
          'Документ зафіксовано для підписання — спершу скасуйте фіксацію (якщо ще немає підписів)',
        );
      }
    }
    if (dto.tckId) {
      const tck = await this.tckRepo.findOneBy({ id: dto.tckId });
      if (!tck) throw new BadRequestException('ТЦК не знайдено');
      letter.tckId = tck.id;
      // «Відомість ВТО» prints its addressee from the frozen statement too — readdressed, it follows the letter
      const vto = letter.type === 'VTO_STATEMENT' ? readVtoSnapshot(letter.params) : null;
      if (vto) letter.params = { ...letter.params, ...sealVtoSnapshot({ ...vto, tckName: tck.name }) };
      const disposal = letter.type === 'VTO_DISPOSAL_NOTICE' ? readDisposalSnapshot(letter.params) : null;
      if (disposal) letter.params = { ...letter.params, ...sealDisposalSnapshot({ ...disposal, tckName: tck.name }) };
    }
    const { tckId: _ignored, ...rest } = dto;
    Object.assign(letter, rest);
    await this.repo.save(letter);
    return this.get(id);
  }

  async remove(id: string) {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    // a notice entered by hand (sent before the system) may be removed if it was entered by mistake
    if (letter.status === 'SENT' && !letter.external)
      throw new BadRequestException('Надісланий лист видаляти не можна');
    if (await this.signatureRepo.countBy({ letterId: id }))
      throw new BadRequestException('Підписаний лист видаляти не можна');
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(EmployeeChange).update({ letterId: id }, { letterId: null });
      await m.getRepository(OutgoingLetter).delete(id);
    });
  }

  /** Handed over to the TCK: how, when and under which tracking / registration number. */
  async markSent(id: string, user: AuthUser, dto: MarkSentDto) {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (letter.status === 'SENT') throw new BadRequestException('Лист вже позначено переданим у ТЦК');
    if (dto.sentDate && dto.sentDate < letter.date) {
      throw fieldErrors([{ field: 'sentDate', message: 'Дата передачі не може бути раніше дати листа' }]);
    }
    letter.status = 'SENT';
    letter.sentAt = !dto.sentDate || dto.sentDate === todayIso() ? new Date() : new Date(`${dto.sentDate}T12:00:00`);
    letter.sentMethod = dto.method;
    letter.sentTrack = (dto.track ?? '').trim();
    await this.repo.save(letter);
    await this.audit(
      id,
      'SEND',
      { channel: [null, dto.method], ...(letter.sentTrack ? { sentTrack: [null, letter.sentTrack] } : {}) },
      user,
    );
    return this.get(id);
  }

  /**
   * Delivery details of a letter already handed over: the way, the tracking number,
   * the incoming number and date the TCK put on the copy (the proof of receipt).
   */
  async updateDelivery(id: string, user: AuthUser, dto: UpdateDeliveryDto) {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (letter.status !== 'SENT') throw new BadRequestException(PROOF_ONLY_SENT);
    const next = {
      sentMethod: dto.method ?? letter.sentMethod,
      sentTrack: dto.track === undefined ? letter.sentTrack : dto.track.trim(),
      receivedNumber: dto.receivedNumber === undefined ? letter.receivedNumber : dto.receivedNumber.trim(),
      receivedDate: dto.receivedDate === undefined ? letter.receivedDate : dto.receivedDate || null,
    };
    if (next.receivedDate && next.receivedDate < letter.date) {
      throw fieldErrors([{ field: 'receivedDate', message: 'ТЦК не міг отримати лист раніше дати листа' }]);
    }
    const diff: Record<string, [unknown, unknown]> = {};
    for (const key of Object.keys(next) as (keyof typeof next)[]) {
      if (next[key] !== letter[key]) diff[key] = [letter[key], next[key]];
    }
    if (!Object.keys(diff).length) return this.get(id);
    Object.assign(letter, next);
    await this.repo.save(letter);
    await this.audit(id, 'UPDATE', diff, user);
    return this.get(id);
  }

  /** Proof files of a letter (without the storage keys). */
  async proofs(letterId: string): Promise<LetterProofSummary[]> {
    const rows = await this.proofRepo.find({ where: { letterId }, order: { createdAt: 'ASC' } });
    return rows.map(({ id, fileName, mime, size, uploadedByName, createdAt }) => ({
      id,
      fileName,
      mime,
      size,
      uploadedByName,
      createdAt,
    }));
  }

  /**
   * A proof that the letter reached the TCK: PDF / JPG / PNG up to 5 MB, checked by its content (not the name),
   * stored write-once; the same file twice is refused.
   */
  async addProof(id: string, file: UploadedProof | undefined, user: AuthUser) {
    if (!file?.buffer?.length) throw new BadRequestException('Оберіть файл: скан PDF або фото JPG / PNG');
    if (file.buffer.length > PROOF_MAX_BYTES) throw new BadRequestException('Файл більший за 5 МБ');
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (letter.status !== 'SENT') throw new BadRequestException(PROOF_ONLY_SENT);
    if ((await this.proofRepo.countBy({ letterId: id })) >= PROOFS_PER_LETTER) {
      throw new BadRequestException(`До листа можна додати не більше ${PROOFS_PER_LETTER} файлів`);
    }
    // multer gives the name in latin1
    const fileName = proofFileName(Buffer.from(file.originalname, 'latin1').toString('utf8'));
    await this.uploads.assertSafe(file.buffer, fileName, 'proof', { user });
    const kind = sniff(file.buffer) as keyof typeof PROOF_MIME;
    const mime = PROOF_MIME[kind];
    const hash = sha256(file.buffer);
    if (await this.proofRepo.existsBy({ letterId: id, sha256: hash })) {
      throw new ConflictException('Цей файл вже додано до листа');
    }
    const key = `letters/${letter.year}/${letter.id}/proof-${randomUUID()}.${kind === 'jpeg' ? 'jpg' : kind}`;
    await this.storage.put(key, file.buffer, mime);
    const saved = await this.proofRepo.save(
      this.proofRepo.create({
        letterId: id,
        fileKey: key,
        fileName,
        mime,
        size: file.buffer.length,
        sha256: hash,
        uploadedById: user.id,
        uploadedByName: user.fullName,
      }),
    );
    await this.audit(id, 'CREATE', { proof: [null, `${fileName} (${hash.slice(0, 12)})`] }, user);
    return {
      id: saved.id,
      fileName,
      mime,
      size: saved.size,
      uploadedByName: saved.uploadedByName,
      createdAt: saved.createdAt,
    };
  }

  /** The proof file as uploaded; its hash is checked so a changed file is never handed out. */
  async proofFile(letterId: string, proofId: string) {
    const proof = await this.proofRepo.findOneBy({ id: proofId, letterId });
    if (!proof) throw new NotFoundException('Файл підтвердження не знайдено');
    const buffer = await this.storage.get(proof.fileKey);
    if (sha256(buffer) !== proof.sha256) {
      throw new ConflictException('Цілісність файлу порушено — зверніться до адміністратора');
    }
    return { buffer, fileName: proof.fileName, mime: proof.mime };
  }

  /** A file added by mistake: the record goes, the journal keeps its name and hash (the storage is write-once). */
  async removeProof(letterId: string, proofId: string, user: AuthUser) {
    const proof = await this.proofRepo.findOneBy({ id: proofId, letterId });
    if (!proof) throw new NotFoundException('Файл підтвердження не знайдено');
    await this.proofRepo.delete(proof.id);
    await this.audit(letterId, 'DELETE', { proof: [`${proof.fileName} (${proof.sha256.slice(0, 12)})`, null] }, user);
  }

  async document(id: string): Promise<FileResult> {
    const letter = await this.repo.findOne({ where: { id }, relations: { changes: true } });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    // a document frozen for signing is never regenerated
    if (letter.documentKey) {
      const { buffer, filename } = await this.frozenDocument(id);
      return { buffer, filename };
    }
    if (letter.external) throw new BadRequestException(EXTERNAL_NO_DOCUMENT);
    const safeNumber = letter.number.replace(/[\\/:*?"<>|]/g, '-');
    const ref = { number: letter.number, date: letter.date };

    if (letter.type === 'CHANGE_NOTICE') {
      const rows = await this.ensureNotices(letter);
      if (!rows.length) throw new BadRequestException('У листі немає повідомлень');
      const [org, responsible, tck, letterhead] = await Promise.all([
        this.legalEntities.requisites(letter.legalEntityId),
        this.legalEntities.responsible(letter.legalEntityId),
        letter.tckId ? this.tckRepo.findOneBy({ id: letter.tckId }) : null,
        this.legalEntities.letterheadSettings(letter.legalEntityId),
      ]);
      const notices = rows.map((r) => ({
        ...(JSON.parse(r.content) as NoticeSnapshot),
        sequence: r.sequence,
        changeType: r.changeType,
      }));
      const buffer = await buildChangeNotice({ letter: ref, tck, notices, org, responsible, letterhead });
      const people = new Set(rows.map((r) => r.employeeName));
      const who = people.size === 1 ? notices[0].lastName : employeesCount(people.size);
      return { buffer, filename: `Повідомлення ${safeNumber} ${who}.docx` };
    }

    const params = letter.params as LetterParams;
    const reportDate = params.reportDate ?? letter.date;
    if (letter.type === 'LISTS') {
      const extract = !!params.employeeIds?.length || !!params.byTck;
      // formed lists: the letter prints exactly the rows that were formed
      const rows = params.snapshotId
        ? (await this.listSnapshots.rowsFor(params.snapshotId, letter.legalEntityId)).rows
        : undefined;
      const doc = await this.reports.listsDocx(reportDate, {
        groups: params.groups ?? LIST_GROUPS,
        onlyIds: params.employeeIds ?? undefined,
        tckId: params.byTck ? letter.tckId : null,
        letter: ref,
        legalEntityId: letter.legalEntityId,
        rows,
      });
      const ext = doc.kind === 'zip' ? 'zip' : 'docx';
      const tck = doc.tckName ? ` ${fileNamePart(doc.tckName)}` : '';
      return {
        buffer: doc.buffer,
        filename: `${extract ? EXTRACT_FILE_NAME : 'Списки'} ${safeNumber}${tck} ${reportDate}.${ext}`,
      };
    }
    if (letter.type === 'OPERATIONAL_REPORT') {
      const buffer = await this.reports.operationalDocx(reportDate, ref, letter.legalEntityId);
      return { buffer, filename: `Відомість ${safeNumber} ${reportDate}.docx` };
    }
    if (letter.type === 'VTO_STATEMENT') {
      // the statement as it was formed — never rebuilt from the vehicles and the cards of today
      const snapshot = readVtoSnapshot(params);
      if (!snapshot) throw new BadRequestException(VTO_NO_SNAPSHOT);
      const [org, responsible, tck, letterhead] = await Promise.all([
        this.legalEntities.requisites(letter.legalEntityId),
        this.legalEntities.responsible(letter.legalEntityId),
        letter.tckId ? this.tckRepo.findOneBy({ id: letter.tckId }) : null,
        this.legalEntities.letterheadSettings(letter.legalEntityId),
      ]);
      const buffer = await buildVtoDocument({ letter: ref, snapshot, org, tck, letterhead, responsible });
      return { buffer, filename: `Відомість ВТО ${safeNumber} ${reportDate}.docx` };
    }
    if (letter.type === 'VTO_DISPOSAL_NOTICE') {
      // the vehicles as they were reported — never re-read from the table of today
      const snapshot = readDisposalSnapshot(params);
      if (!snapshot) throw new BadRequestException(VTO_NO_DISPOSAL_SNAPSHOT);
      const [org, responsible, tck, letterhead] = await Promise.all([
        this.legalEntities.requisites(letter.legalEntityId),
        this.legalEntities.responsible(letter.legalEntityId),
        letter.tckId ? this.tckRepo.findOneBy({ id: letter.tckId }) : null,
        this.legalEntities.letterheadSettings(letter.legalEntityId),
      ]);
      const buffer = await buildVtoDisposalNotice({ letter: ref, snapshot, org, tck, letterhead, responsible });
      return { buffer, filename: `Повідомлення про відчуження ТЗ ${safeNumber}.docx` };
    }
    throw new BadRequestException('Для цього типу листа документ не формується');
  }

  /**
   * The cover letter and / or the inventory (form 107) of a letter with lists or extracts sent for reconciliation.
   * The counts of people are those of the letter's lists (formed lists — exactly their rows).
   */
  async reconciliation(id: string, part: ReconciliationPart): Promise<FileResult> {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (letter.type !== 'LISTS') {
      throw new BadRequestException('Супровідний лист і опис для звірки — лише для листів зі списками чи витягами');
    }
    const safeNumber = letter.number.replace(/[\\/:*?"<>|]/g, '-');

    // everything for the envelope: the cover letter with its inventory, the extract, the inventory for the post
    // and the envelope label (access to the letter is checked by the controller)
    if (part === 'all') {
      const [cover, extract, post, label] = await Promise.all([
        this.reconciliation(id, 'cover'),
        this.document(id),
        this.reconciliation(id, 'inventory'),
        this.labels([id]),
      ]);
      const zip = new JSZip();
      zip.file(`1 ${cover.filename}`, cover.buffer);
      zip.file(`2 ${extract.filename}`, extract.buffer);
      zip.file(`3 ${post.filename}`, post.buffer);
      zip.file(`4 ${label.filename}`, label.buffer);
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      return { buffer, filename: `Звірка ${safeNumber}.zip` };
    }

    const params = letter.params as LetterParams;
    const reportDate = params.reportDate ?? letter.date;
    const extract = !!params.employeeIds?.length || !!params.byTck;
    const filter = {
      onlyIds: params.employeeIds ?? undefined,
      tckId: params.byTck ? letter.tckId : null,
    };
    // the same people as in the document: an extract — without those dismissed by the date
    const formed = params.snapshotId
      ? (await this.listSnapshots.rowsFor(params.snapshotId, letter.legalEntityId)).rows
      : null;
    const rows = formed
      ? extract
        ? await this.reports.extractRows(formed, reportDate, filter)
        : formed
      : (
          await this.reports.lists(reportDate, {
            ...filter,
            groups: params.groups ?? LIST_GROUPS,
            legalEntityId: letter.legalEntityId,
          })
        ).rows;
    // the sheets of every list — the same document as the letter prints (the built-in layout; own templates — null)
    const sheets = await this.reports.listSheets(reportDate, rows, {
      extract,
      legalEntityId: letter.legalEntityId,
      letter: { number: letter.number, date: letter.date },
    });
    const sections = LIST_SECTIONS.map((section) => ({
      section,
      people: rows.filter((r) => r.section === section).length,
      sheets: sheets.get(section) ?? null,
    })).filter((s) => s.people > 0);
    if (!sections.length) {
      throw new BadRequestException(
        'У листі нікого немає: особи цього ТЦК звільнені або не перебувають на обліку — звірка не потрібна',
      );
    }

    // the people in the order of the lists, each with his eВОД (when it is in the card)
    const order = [...new Set(rows.map((r) => r.employeeId))];
    const employees = await this.dataSource.getRepository(Employee).find({
      where: { id: In(order) },
      relations: { militaryDocuments: true },
    });
    const byId = new Map(employees.map((e) => [e.id, e]));
    const people = order.flatMap((employeeId) => {
      const e = byId.get(employeeId);
      if (!e) return [];
      const evod = (e.militaryDocuments ?? []).find((d) => isElectronicDocType(d.type));
      return [
        {
          lastName: e.lastName,
          firstName: e.firstName,
          middleName: e.middleName,
          birthDate: e.birthDate,
          evod: evod
            ? { number: evod.number, generatedDate: evod.generatedDate, generatedTime: evod.generatedTime }
            : null,
        },
      ];
    });

    const [org, responsible, tck, labels, letterhead] = await Promise.all([
      this.legalEntities.requisites(letter.legalEntityId),
      this.legalEntities.responsible(letter.legalEntityId),
      letter.tckId ? this.tckRepo.findOneBy({ id: letter.tckId }) : null,
      this.legalEntities.labelSettings(letter.legalEntityId),
      this.legalEntities.letterheadSettings(letter.legalEntityId),
    ]);
    const buffer = await buildReconciliation({
      letter: { number: letter.number, date: letter.date },
      letterhead,
      declaredValue: labels.declaredValue,
      reportDate,
      tck,
      org,
      responsible,
      extract,
      sections,
      people,
      part,
    });
    const name = part === 'inventory' ? 'Опис вкладення ф107' : 'Супровідний лист';
    return { buffer, filename: `${name} ${safeNumber}.docx` };
  }

  /**
   * The inventory for the post office (form 107, two copies) of a letter whose document has none: the
   * operational report and other letters. The notices carry it inside, the lists — in the reconciliation set.
   */
  async inventory(id: string): Promise<FileResult> {
    const letter = await this.repo.findOne({ where: { id }, relations: { tck: true } });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (!letter.tck) throw new BadRequestException('Оберіть ТЦК-адресата листа — опис складається на його ім’я');
    const [org, labels] = await Promise.all([
      this.legalEntities.requisites(letter.legalEntityId),
      this.legalEntities.labelSettings(letter.legalEntityId),
    ]);
    const params = (letter.params ?? {}) as LetterParams;
    const ref = `від ${formatUa(letter.date)} р. № ${letter.number}`;
    let items: InventoryItem[];
    if (letter.type === 'CHANGE_NOTICE') {
      const rows = await this.ensureNotices(letter);
      if (!rows.length) throw new BadRequestException('У листі немає повідомлень');
      const notices = rows.map((r) => ({
        ...(JSON.parse(r.content) as NoticeSnapshot),
        sequence: r.sequence,
        changeType: r.changeType,
      }));
      items = changeNoticeInventoryItems({ number: letter.number, date: letter.date }, notices);
    } else if (letter.type === 'VTO_STATEMENT') {
      const snapshot = readVtoSnapshot(params);
      if (!snapshot) throw new BadRequestException(VTO_NO_SNAPSHOT);
      // the cover letter as the document prints it — so its sheets are counted too
      const [responsible, letterhead] = await Promise.all([
        this.legalEntities.responsible(letter.legalEntityId),
        this.legalEntities.letterheadSettings(letter.legalEntityId),
      ]);
      items = vtoInventoryItems({ number: letter.number, date: letter.date }, snapshot, {
        org,
        tck: letter.tck,
        letterhead,
        responsible,
      });
    } else if (letter.type === 'VTO_DISPOSAL_NOTICE') {
      const snapshot = readDisposalSnapshot(params);
      if (!snapshot) throw new BadRequestException(VTO_NO_DISPOSAL_SNAPSHOT);
      items = vtoDisposalInventoryItems({ number: letter.number, date: letter.date }, snapshot);
    } else if (letter.type === 'OPERATIONAL_REPORT') {
      items = [
        {
          name: `Відомість оперативного обліку призовників, військовозобов’язаних та резервістів станом на ${formatUa(params.reportDate ?? letter.date)} р. (лист ${ref})`,
          copies: 1,
        },
      ];
    } else {
      items = [{ name: `Лист${letter.subject ? ` «${letter.subject}»` : ''} ${ref}`, copies: 1 }];
    }
    const buffer = await buildInventory({
      org,
      tck: letter.tck,
      items,
      declaredValue: labels.declaredValue,
      title: `Опис вкладення ${letter.number}`,
    });
    const safeNumber = letter.number.replace(/[\\/:*?"<>|]/g, '-');
    return { buffer, filename: `Опис вкладення ф107 ${safeNumber}.docx` };
  }

  /**
   * Everything for the envelope of a letter with notices or of the operational report — each a file of its own:
   * the letter (with the notices / the report), the inventory for the post (form 107) and the envelope label.
   */
  async postPackage(id: string): Promise<FileResult> {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (letter.type === 'LISTS') return this.reconciliation(id, 'all');
    const [doc, inventory, label] = await Promise.all([this.document(id), this.inventory(id), this.labels([id])]);
    const zip = new JSZip();
    zip.file(`1 ${doc.filename}`, doc.buffer);
    zip.file(`2 ${inventory.filename}`, inventory.buffer);
    zip.file(`3 ${label.filename}`, label.buffer);
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    return { buffer, filename: `Для пошти ${letter.number.replace(/[\\/:*?"<>|]/g, '-')}.zip` };
  }

  /** Document frozen for e-signing, with an integrity check by SHA-256. */
  async frozenDocument(id: string) {
    const letter = await this.repo.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    if (!letter.documentKey || !letter.documentSha256) {
      throw new BadRequestException('Спочатку зафіксуйте документ для підписання');
    }
    const buffer = await this.storage.get(letter.documentKey);
    if (sha256(buffer) !== letter.documentSha256) {
      throw new ConflictException('Цілісність зафіксованого документа порушено — зверніться до адміністратора');
    }
    return { letter, buffer, filename: letter.documentFilename ?? 'document.docx' };
  }

  /** Document + all .p7s signature files; null when the letter is not signed. */
  async signedAttachments(id: string) {
    const sigs = await this.signatureRepo.find({ where: { letterId: id }, order: { createdAt: 'ASC' } });
    if (!sigs.length) return null;
    const { buffer, filename } = await this.frozenDocument(id);
    const attachments = [{ filename, content: buffer, contentType: documentMime(filename) }];
    for (const [i, sig] of sigs.entries()) {
      attachments.push({
        filename: sigs.length === 1 ? `${filename}.p7s` : `${filename}.${i + 1}.p7s`,
        content: await this.storage.get(sig.fileKey),
        contentType: P7S_MIME,
      });
    }
    return attachments;
  }

  private audit(entityId: string, action: string, diff: Record<string, [unknown, unknown]>, user: AuthUser) {
    return this.dataSource
      .getRepository(AuditLog)
      .save({ entity: 'letter', entityId, action, diff, userId: user.id, userName: user.fullName });
  }
}
