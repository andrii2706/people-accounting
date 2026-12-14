import { hasDeferralAt } from '../military/personal-list.js';
import { isElectronicDocType, normalizePhone, normalizeVos } from '../military/employee-rules.js';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, type EntityManager, In, IsNull, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { blindIndex } from '../common/crypto/field-encryption.js';
import { fieldErrors } from '../common/validators/validators.js';
import { addDays, formatUa, todayIso } from '../common/utils/dates.utils.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import type { CreateEmployeeOptions, CreateManyOptions } from '../shared/interfaces/import.interface.js';
import { CHANGE_TYPE_LABELS } from '../military/dictionaries.js';
import { familyText, militaryDocText, passportText, vosText } from '../military/employee-format.js';
import { matchTck } from '../military/tck-match.js';
import { QuotaWatchService } from '../notifications/quota-watch.service.js';
import { EmployeeFieldHistory } from './entities/employee-field-history.entity.js';
import { HISTORY_CONTACT_FIELDS } from './employees.constants.js';
import { quotaReason, shortName } from './utils/employee-text.utils.js';
import type { DismissalNoticeView, FieldHistoryView, TckMatchView } from '../shared/interfaces/employee.interface.js';
import { notificationDeadline } from '../military/military-logic.js';
import { OrganizationService } from '../organization/organization.service.js';
import { Tck } from '../dictionaries/tck.entity.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service.js';
import { deriveEmployee } from './utils/employee-view.utils.js';
import { historyEntries } from './utils/history.utils.js';
import { CHANGE_RULES, NULLABLE_DATES, RECENT_NOTICE_DAYS } from './employees.constants.js';
import { summarizeWarnings } from './utils/employee-list.utils.js';
import {
  applyDeferral,
  applyEducations,
  applyPositions,
  applyRank,
  applyReservation,
} from './utils/employee-normalize.utils.js';
import { capitalizeName, capitalizeNames, educationsText, positionsText } from './utils/employee-text.utils.js';
import { assertIdentityKept } from './utils/employee-identity.utils.js';
import type {
  CreateEmployeeDto,
  DismissEmployeeDto,
  EmployeeQueryDto,
  UpdateChangeDto,
  UpdateEmployeeDto,
} from './employees.dto.js';
import { AuditLog } from './entities/audit-log.entity.js';
import { EmployeeChange } from './entities/employee-change.entity.js';
import { Employee } from './entities/employee.entity.js';
import { EmployeeEducation } from './entities/employee-education.entity.js';
import { EmployeePosition } from './entities/employee-position.entity.js';
import { FamilyMember } from './entities/family-member.entity.js';
import { MilitaryDocument } from './entities/military-document.entity.js';
import type { AuditAction } from '../shared/interfaces/common.interface.js';
import type { AuthUser, Scope } from '../shared/interfaces/auth.interface.js';
import { assertInScope, inScope } from '../common/utils/entity-scope.utils.js';

import type { ChangeType } from '../shared/interfaces/dictionary.interface.js';
import type { EmployeeCountRow } from '../shared/interfaces/letter.interface.js';
import { SecurityService } from '../security/security.service.js';
import { EmployeeVersionStore } from './versions/employee-version-store.service.js';
import { EmployeeFilesService } from './files/employee-files.service.js';
import type { UpdateEmployeeOptions } from '../shared/interfaces/employee-version.interface.js';

const NO_NOTICE: DismissalNoticeView = { status: 'NONE', letterNumber: null, deadline: null };

@Injectable()
export class EmployeesService {
  constructor(
    @InjectRepository(Employee) private readonly repo: Repository<Employee>,
    @InjectRepository(EmployeeChange) private readonly changeRepo: Repository<EmployeeChange>,
    @InjectRepository(AuditLog) private readonly auditRepo: Repository<AuditLog>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly org: OrganizationService,
    private readonly auditService: AuditService,
    private readonly entities: LegalEntitiesService,
    @Optional() private readonly security?: SecurityService,
    @Optional() private readonly quota?: QuotaWatchService,
    // every save of a card leaves a full version («Дані станом на дату», «Повернути попередні дані»)
    @Optional() private readonly versions?: EmployeeVersionStore,
    // the copies of the military registration documents: the storage objects go with the card
    @Optional() private readonly files?: EmployeeFilesService,
  ) {}

  async list(query: EmployeeQueryDto) {
    const date = query.date ?? todayIso();
    const qb = this.repo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.tck', 'tck')
      .leftJoinAndSelect('e.legalEntity', 'le')
      .leftJoinAndSelect('e.militaryDocuments', 'md')
      .orderBy('e.lastName', 'ASC')
      .addOrderBy('e.firstName', 'ASC');

    if (query.search?.trim()) {
      const raw = query.search.trim();
      const term = `%${raw.toLowerCase()}%`;
      // RNOKPP is encrypted — search only by exact value via the blind index
      const rnokppHash = /^\d{10}$/.test(raw) ? blindIndex(raw) : null;
      qb.andWhere(
        new Brackets((w) => {
          w.where("LOWER(e.lastName || ' ' || e.firstName || ' ' || e.middleName) LIKE :term", { term })
            .orWhere('LOWER(e.personnelNumber) LIKE :term', { term })
            .orWhere('LOWER(e.position) LIKE :term', { term });
          if (rnokppHash) w.orWhere('e.rnokppHash = :rnokppHash', { rnokppHash });
        }),
      );
    }
    const status = query.status ?? 'active';
    // the list moves an employee to «Звільнені» on the dismissal day itself; the registration lists keep the
    // person until the end of that day (isEmployedAt), as the last working day still counts
    if (status === 'active') {
      qb.andWhere('(e.dismissalDate IS NULL OR e.dismissalDate > :date)', { date });
    } else if (status === 'dismissed') {
      qb.andWhere('e.dismissalDate <= :date', { date });
    }
    if (query.tckId) qb.andWhere('e.tckId = :tckId', { tckId: query.tckId });
    if (query.legalEntityId) qb.andWhere('e.legalEntityId = :entityId', { entityId: query.legalEntityId });

    const [employees, pendingCounts, org] = await Promise.all([
      qb.getMany(),
      this.pendingCountsByEmployee(),
      this.org.get(),
    ]);
    const dismissalNotices = await this.dismissalNotices(
      employees.filter((e) => e.dismissalDate).map((e) => e.id),
      org.notifyDeadlineDays,
      employees,
    );

    let items = employees.map((e) => ({
      id: e.id,
      personnelNumber: e.personnelNumber,
      gender: e.gender,
      lastName: e.lastName,
      firstName: e.firstName,
      middleName: e.middleName,
      birthDate: e.birthDate,
      position: e.position,
      department: e.department,
      hireDate: e.hireDate,
      dismissalDate: e.dismissalDate,
      dismissalOrderDocName: e.dismissalOrderDocName,
      dismissalOrderNumber: e.dismissalOrderNumber,
      dismissalOrderDate: e.dismissalOrderDate,
      dismissalNotice: e.dismissalDate ? (dismissalNotices.get(e.id) ?? NO_NOTICE) : null,
      rankCode: e.rankCode,
      vos: vosText(e),
      tckName: e.tck?.name ?? '',
      legalEntityId: e.legalEntityId,
      legalEntityName: e.legalEntity ? e.legalEntity.shortName || e.legalEntity.fullName : '',
      reservationUntil: e.reserved ? e.reservationUntil : null,
      /** Deferral in force on the date (and the employee is not reserved). */
      deferral: !e.reserved && hasDeferralAt(e, date, org.mobilizationUntil),
      deferralUntil: e.deferralUntilMobilizationEnd ? null : e.deferralUntil,
      pendingChanges: pendingCounts.get(e.id) ?? 0,
      ...summarizeWarnings(deriveEmployee(e, date, org.alertDays)),
    }));

    if (query.group) items = items.filter((i) => (query.group === 'NONE' ? !i.listGroup : i.listGroup === query.group));
    if (query.category) items = items.filter((i) => i.dutyCategory === query.category);
    if (query.withWarnings === 'true') items = items.filter((i) => i.warnings.length > 0 || i.pendingChanges > 0);

    return { date, total: items.length, items };
  }

  async findEntity(id: string, manager?: EntityManager): Promise<Employee> {
    const repo = manager?.getRepository(Employee) ?? this.repo;
    const employee = await repo.findOne({ where: { id }, relations: { tck: true, familyMembers: true } });
    if (!employee) throw new NotFoundException('Працівника не знайдено');
    employee.familyMembers?.sort((a, b) => (a.birthDate ?? '').localeCompare(b.birthDate ?? ''));
    employee.militaryDocuments?.sort((a, b) => a.sortOrder - b.sortOrder);
    employee.positions?.sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''));
    employee.educations?.sort((a, b) => a.sortOrder - b.sortOrder);
    return employee;
  }

  async get(id: string, viewer?: AuthUser) {
    const [employee, org] = await Promise.all([this.findEntity(id), this.org.get()]);
    if (viewer) {
      await this.auditService.log('employee', id, 'VIEW', {}, viewer);
      // an unusual number of cards within an hour → a letter to the administrators (in the background)
      void this.security?.checkViews(viewer);
    }
    const changes = await this.changeRepo.find({
      where: { employeeId: id },
      relations: { letter: true },
      order: { effectiveDate: 'DESC', createdAt: 'DESC' },
    });
    const history = await this.dataSource.getRepository(EmployeeFieldHistory).find({
      where: { employeeId: id },
      order: { effectiveDate: 'DESC', createdAt: 'DESC' },
    });
    return {
      ...employee,
      derived: deriveEmployee(employee, todayIso(), org.alertDays),
      changes: changes.map((c) => this.changeView(c, org.notifyDeadlineDays, employee)),
      fieldHistory: history.map((h): FieldHistoryView => ({
        id: h.id,
        field: h.field,
        oldValue: h.oldValue,
        newValue: h.newValue,
        effectiveDate: h.effectiveDate,
        oldEffectiveDate: h.oldEffectiveDate,
        basis: h.basis,
        createdAt: h.createdAt,
      })),
    };
  }

  /** History of the card in human-readable form (who, when, which field from → to). */
  async auditTrail(id: string) {
    const [rows, employee, tcks, entities] = await Promise.all([
      this.auditRepo.find({ where: { entity: 'employee', entityId: id }, order: { createdAt: 'DESC' }, take: 300 }),
      this.repo.findOne({ where: { id }, loadEagerRelations: false, select: { id: true, gender: true } }),
      this.dataSource.getRepository(Tck).find({ select: { id: true, name: true } }),
      this.dataSource.getRepository(LegalEntity).find({ select: { id: true, fullName: true, shortName: true } }),
    ]);
    const names = new Map([
      ...tcks.map((t): [string, string] => [t.id, t.name]),
      ...entities.map((e): [string, string] => [e.id, e.shortName || e.fullName]),
    ]);
    const entries = historyEntries(rows, names, employee?.gender ?? 'M');
    // the version each entry produced — the card opens it from «Історія змін»
    const versions = await this.versions?.byAuditEntries(
      id,
      entries.map((e) => e.id),
    );
    return entries.map((e) => {
      const version = versions?.get(e.id);
      return version ? { ...e, versionId: version.id, versionNumber: version.number } : e;
    });
  }

  async create(dto: CreateEmployeeDto, user: AuthUser) {
    const { id } = await this.dataSource.transaction((m) => this.createIn(m, dto, user));
    const created = await this.get(id);
    await this.quota?.recalc([created.legalEntityId], `Прийнято: ${shortName(created)}`);
    return created;
  }

  /**
   * Bulk creation (import from a file) — all or nothing, in one transaction.
   * `hireNotices` — which hiring / dismissal notices to queue: RECENT — only when the date is within
   * the last RECENT_NOTICE_DAYS days (people hired long ago were reported before), ALL, NONE.
   */
  async createMany(dtos: CreateEmployeeDto[], user: AuthUser, opts: CreateManyOptions) {
    const result = await this.dataSource.transaction(async (m) => {
      const ids: string[] = [];
      let notices = 0;
      const since = opts.hireNotices === 'RECENT' ? addDays(todayIso(), -RECENT_NOTICE_DAYS) : null;
      const wants = (date: IsoDate | null) =>
        !!date && (opts.hireNotices === 'ALL' || (opts.hireNotices === 'RECENT' && date >= since!));
      for (const dto of dtos) {
        const created = await this.createIn(m, dto, user, { source: opts.source, wantsNotice: wants });
        ids.push(created.id);
        notices += created.notices;
      }
      return { ids, notices };
    });
    if (this.quota && result.ids.length) {
      const rows = await this.repo.find({
        where: { id: In(result.ids) },
        select: { id: true, legalEntityId: true },
        loadEagerRelations: false,
      });
      await this.quota.recalc(
        rows.map((r) => r.legalEntityId),
        `Додано працівників: ${result.ids.length}`,
      );
    }
    return result;
  }

  private async createIn(m: EntityManager, dto: CreateEmployeeDto, user: AuthUser, opts: CreateEmployeeOptions = {}) {
    // a card created by hand always queues its notices; the import decides per date
    const wantsNotice = opts.wantsNotice ?? ((date: IsoDate | null) => !!date);
    let notices = 0;
    const { changeMeta, familyMembers, militaryDocuments, positions, educations, ...data } = dto;
    const employee = m.getRepository(Employee).create(this.normalize(data) as Partial<Employee>);
    employee.legalEntityId = await this.entities.resolveForEmployee(data.legalEntityId);
    // without an educations list (e.g. import) the education fields of the card become the first entry
    employee.educations = this.educationRows(
      m,
      educations ?? [
        {
          level: employee.educationLevel,
          specialty: employee.educationSpecialty,
          document: employee.educationDocument,
          documentDate: employee.educationDocumentDate,
        },
      ],
    );
    if (educations) applyEducations(employee);
    applyRank(employee);
    applyReservation(employee);
    applyDeferral(employee);
    employee.familyMembers = (familyMembers ?? []).map((f) =>
      m.getRepository(FamilyMember).create({
        ...capitalizeNames(f),
        middleName: capitalizeName(f.middleName ?? ''),
        birthDate: f.birthDate || null,
      }),
    );
    employee.militaryDocuments = this.documents(m, militaryDocuments ?? []);
    // without a positions list (e.g. import) the position from the card becomes the first entry
    const list = positions?.length
      ? positions
      : employee.position
        ? [
            {
              position: employee.position,
              department: employee.department,
              since: employee.hireDate,
              orderDocName: employee.hireOrderDocName,
              orderNumber: employee.hireOrderNumber,
              orderDate: employee.hireOrderDate,
            },
          ]
        : [];
    employee.positions = this.positionRows(m, list);
    applyPositions(employee);
    const saved = await m.getRepository(Employee).save(employee);

    if (saved.hireDate && wantsNotice(saved.hireDate)) {
      notices++;
      await this.addChange(
        m,
        saved,
        'HIRE',
        '',
        saved.position,
        saved.hireDate,
        changeMeta?.basis || this.hireBasis(saved),
        user,
      );
    }
    if (saved.dismissalDate && wantsNotice(saved.dismissalDate)) {
      notices++;
      await this.addChange(
        m,
        saved,
        'DISMISSAL',
        saved.position,
        '',
        saved.dismissalDate,
        this.dismissalBasis(saved),
        user,
      );
    }
    const diff: Record<string, [unknown, unknown]> = { fullName: [null, `${saved.lastName} ${saved.firstName}`] };
    if (opts.source) diff.source = [null, opts.source];
    const entry = await this.log(m, saved.id, 'CREATE', diff, user);
    if (this.versions) {
      await this.versions.capture(m, await this.findEntity(saved.id, m), user, {
        source: opts.source ? 'IMPORT' : 'CREATE',
        auditLogId: entry.id,
      });
    }
    return { id: saved.id, notices };
  }

  /**
   * Saves the changes of a card. `opts` — when the save is not a plain edit (a restore from a version): it is
   * journalled and versioned as such, everything else (checks, TCK notices, history, quota) is the same.
   */
  async update(id: string, dto: UpdateEmployeeDto, user: AuthUser, opts: UpdateEmployeeOptions = {}) {
    const { changeMeta, familyMembers, militaryDocuments, positions, educations, ...data } = dto;
    let quotaWhy = '';
    let quotaEntities: (string | null)[] = [];
    await this.dataSource.transaction(async (m) => {
      const employee = await this.findEntity(id, m);
      const before = structuredClone(employee);
      // a card saved before the versions appeared: keep what it was before this change
      await this.versions?.ensureBaseline(before, m);
      const beforeFamily = familyText(employee);
      const beforeDocs = militaryDocText(employee);
      const beforePositions = positionsText(employee);
      const beforeEducations = educationsText(employee);

      if (data.legalEntityId) await this.entities.get(data.legalEntityId);
      assertIdentityKept(employee, data, user);
      Object.assign(employee, this.normalize(data));
      applyRank(employee);
      applyReservation(employee);
      applyDeferral(employee);
      if (employee.hireDate && employee.dismissalDate && employee.dismissalDate < employee.hireDate) {
        throw fieldErrors([{ field: 'dismissalDate', message: 'Раніше за дату прийняття' }]);
      }
      if (militaryDocuments) {
        await m.getRepository(MilitaryDocument).delete({ employeeId: id });
        employee.militaryDocuments = this.documents(m, militaryDocuments, id);
      }
      if (educations) {
        await m.getRepository(EmployeeEducation).delete({ employeeId: id });
        employee.educations = this.educationRows(m, educations, id);
        applyEducations(employee);
      }
      if (positions) {
        await m.getRepository(EmployeePosition).delete({ employeeId: id });
        employee.positions = this.positionRows(m, positions, id);
      }
      // the first position follows the hiring even when only the hiring was edited
      applyPositions(employee);
      if (familyMembers) {
        await m.getRepository(FamilyMember).delete({ employeeId: id });
        employee.familyMembers = familyMembers.map((f) =>
          m.getRepository(FamilyMember).create({
            ...capitalizeNames(f),
            employeeId: id,
            middleName: capitalizeName(f.middleName ?? ''),
            birthDate: f.birthDate || null,
          }),
        );
      }
      // otherwise TypeORM takes the FK from the previously loaded relation instead of tckId
      if (data.tckId !== undefined) delete (employee as Partial<Employee>).tck;
      if (data.legalEntityId !== undefined) delete (employee as Partial<Employee>).legalEntity;
      const saved = await m.getRepository(Employee).save(employee);
      const after = await this.findEntity(id, m);

      const diff: Record<string, [unknown, unknown]> = {};
      for (const key of Object.keys(data) as (keyof Employee)[]) {
        if (before[key] !== saved[key]) diff[key] = [before[key], saved[key]];
      }
      if (familyMembers && beforeFamily !== familyText(after)) diff.familyMembers = [beforeFamily, familyText(after)];
      if (militaryDocuments && beforeDocs !== militaryDocText(after))
        diff.militaryDocuments = [beforeDocs, militaryDocText(after)];
      if (positions && beforePositions !== positionsText(after))
        diff.positions = [beforePositions, positionsText(after)];
      if (educations && beforeEducations !== educationsText(after))
        diff.educations = [beforeEducations, educationsText(after)];
      // also derived: the rank clears the title of «Інше звання», the VOS is cut for the rank
      for (const key of [
        'position',
        'department',
        'positionSince',
        'positionOrder',
        'rankCustom',
        'rankCustomComposition',
        'vos',
      ] as const) {
        if (before[key] !== after[key] && !diff[key]) diff[key] = [before[key], after[key]];
      }

      // changes the TCK must be notified about
      const effectiveDate = changeMeta?.effectiveDate ?? todayIso();
      const touched: ChangeType[] = [];
      for (const rule of CHANGE_RULES) {
        const oldValue = rule.value(before);
        const newValue = rule.value(after);
        if (oldValue === newValue) continue;
        if (rule.requireValue && !newValue) continue;
        const basis = changeMeta?.basis || (rule.type === 'POSITION' ? after.positionOrder : '');
        const changeDate = rule.type === 'POSITION' && after.positionSince ? after.positionSince : effectiveDate;
        await this.addChange(m, after, rule.type, oldValue, newValue, changeDate, basis, user);
        touched.push(rule.type);
      }
      // «не повідомляти»: the change stays in the history of the card, but no notice is queued
      if (changeMeta?.notify === false && touched.length) {
        await m
          .getRepository(EmployeeChange)
          .update({ employeeId: id, letterId: IsNull(), skipped: false, type: In(touched) }, { skipped: true });
      }
      await this.recordHistory(m, before, after, effectiveDate, changeMeta?.basis ?? '', user);
      quotaWhy = quotaReason(before, after);
      quotaEntities = [before.legalEntityId, after.legalEntityId];
      if (!before.hireDate && after.hireDate) {
        await this.addChange(m, after, 'HIRE', '', after.position, after.hireDate, this.hireBasis(after), user);
      }
      if (!before.dismissalDate && after.dismissalDate) {
        await this.addChange(
          m,
          after,
          'DISMISSAL',
          after.position,
          '',
          after.dismissalDate,
          this.dismissalBasis(after),
          user,
        );
      }

      const restore = opts.source === 'RESTORE';
      if (restore && Object.keys(diff).length) {
        diff.restoredFrom = [null, opts.restoredFromLabel ?? ''];
        diff.restoreReason = [null, opts.reason ?? ''];
      }
      const entry = Object.keys(diff).length ? await this.log(m, id, restore ? 'RESTORE' : 'UPDATE', diff, user) : null;
      await this.versions?.capture(m, after, user, {
        source: opts.source ?? 'UPDATE',
        effectiveDate,
        basis: changeMeta?.basis ?? '',
        reason: opts.reason,
        restoredFromId: opts.restoredFromId,
        auditLogId: entry?.id ?? null,
      });
    });
    if (quotaWhy) await this.quota?.recalc(quotaEntities, quotaWhy);
    return this.get(id);
  }

  async dismiss(id: string, dto: DismissEmployeeDto, user: AuthUser) {
    await this.dataSource.transaction(async (m) => {
      const employee = await this.findEntity(id, m);
      if (employee.dismissalDate) throw new BadRequestException('Працівника вже звільнено');
      if (employee.hireDate && dto.dismissalDate < employee.hireDate) {
        throw new BadRequestException('Дата звільнення раніша за дату прийняття');
      }
      await this.versions?.ensureBaseline(employee, m);
      employee.dismissalDate = dto.dismissalDate;
      employee.dismissalOrderNumber = dto.dismissalOrderNumber ?? '';
      employee.dismissalOrderDocName = dto.dismissalOrderDocName ?? '';
      employee.dismissalOrderDate = dto.dismissalOrderDate || null;
      await m.getRepository(Employee).save(employee);
      await this.addChange(
        m,
        employee,
        'DISMISSAL',
        employee.position,
        '',
        dto.dismissalDate,
        dto.basis || this.dismissalBasis(employee),
        user,
      );
      const entry = await this.log(m, id, 'DISMISS', { dismissalDate: [null, dto.dismissalDate] }, user);
      if (this.versions) {
        await this.versions.capture(m, await this.findEntity(id, m), user, {
          source: 'DISMISS',
          effectiveDate: dto.dismissalDate,
          basis: dto.basis ?? '',
          auditLogId: entry.id,
        });
      }
    });
    const dismissed = await this.get(id);
    await this.quota?.recalc([dismissed.legalEntityId], `Звільнено: ${shortName(dismissed)}`);
    return dismissed;
  }

  async remove(id: string, user: AuthUser) {
    const employee = await this.findEntity(id);
    // the file rows go by the cascade — their storage objects are removed once the card is gone
    const fileKeys = (await this.files?.keysOf(id)) ?? [];
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(Employee).delete(id);
      await this.log(m, id, 'DELETE', { fullName: [`${employee.lastName} ${employee.firstName}`, null] }, user);
    });
    await this.files?.deleteObjects(fileKeys);
    await this.quota?.recalc([employee.legalEntityId], 'Видалено картку працівника');
  }

  /** The employee belongs to the legal entity of the scope — otherwise «not found» (no hint it exists). */
  async assertAccess(id: string, scope: Scope): Promise<void> {
    if (scope === null) return;
    const e = await this.repo.findOne({ where: { id }, select: { id: true, legalEntityId: true } });
    assertInScope(scope, e?.legalEntityId, 'Працівника не знайдено');
  }

  /** All the employees belong to the legal entity of the scope. */
  async assertAccessMany(ids: string[], scope: Scope): Promise<void> {
    const unique = [...new Set(ids)];
    if (scope === null || !unique.length) return;
    const n = await this.repo.count({ where: { id: In(unique), legalEntityId: scope } });
    if (n !== unique.length) throw new NotFoundException('Працівника не знайдено');
  }

  async pendingChanges(scope: Scope = null) {
    const org = await this.org.get();
    const changes = await this.changeRepo.find({
      where: {
        letterId: IsNull(),
        skipped: false,
        ...(scope ? { employee: { legalEntityId: scope } } : {}),
      },
      relations: { employee: { tck: true, legalEntity: true } },
      order: { effectiveDate: 'ASC' },
    });
    return changes.map((c) => ({
      ...this.changeView(c, org.notifyDeadlineDays, c.employee),
      employee: {
        id: c.employee.id,
        fullName: `${c.employee.lastName} ${c.employee.firstName} ${c.employee.middleName}`.trim(),
        tckId: c.employee.tckId,
        tckName: c.employee.tck?.name ?? '',
        tckNameGenitive: c.employee.tck?.nameGenitive || c.employee.tck?.name || '',
        tckEmail: c.employee.tck?.email ?? '',
        legalEntityId: c.employee.legalEntityId,
        legalEntityName: c.employee.legalEntity
          ? c.employee.legalEntity.shortName || c.employee.legalEntity.fullName
          : '',
      },
    }));
  }

  async updateChange(changeId: string, dto: UpdateChangeDto, scope: Scope = null) {
    const change = await this.changeRepo.findOne({ where: { id: changeId }, relations: { employee: true } });
    if (!change || !inScope(scope, change.employee?.legalEntityId)) {
      throw new NotFoundException('Зміну не знайдено — можливо, її вже повідомлено');
    }
    delete (change as Partial<EmployeeChange>).employee;
    if (change.letterId) throw new BadRequestException('Зміна вже включена до листа');
    Object.assign(change, dto);
    return this.changeRepo.save(change);
  }

  private changeView(c: EmployeeChange, deadlineDays: number, e?: Employee | null) {
    const deadline = notificationDeadline(c.type, c.effectiveDate, e, deadlineDays);
    return {
      id: c.id,
      type: c.type,
      typeLabel: CHANGE_TYPE_LABELS[c.type],
      oldValue: c.oldValue,
      newValue: c.newValue,
      effectiveDate: c.effectiveDate,
      basis: c.basis,
      skipped: c.skipped,
      deadline,
      overdue: !c.letterId && !c.skipped && deadline < todayIso(),
      letter: c.letter
        ? { id: c.letter.id, number: c.letter.number, date: c.letter.date, status: c.letter.status }
        : null,
      createdAt: c.createdAt,
    };
  }

  /** If a change of the same type has not been notified yet — update it instead of duplicating. */
  private async addChange(
    m: EntityManager,
    e: Employee,
    type: ChangeType,
    oldValue: string,
    newValue: string,
    effectiveDate: string,
    basis: string,
    user: AuthUser,
  ) {
    const repo = m.getRepository(EmployeeChange);
    const pending = await repo.findOneBy({ employeeId: e.id, type, letterId: IsNull(), skipped: false });
    if (pending) {
      pending.newValue = newValue;
      pending.effectiveDate = effectiveDate;
      if (basis) pending.basis = basis;
      if (pending.oldValue === newValue) {
        await repo.delete(pending.id); // reverted to the original value — nothing to notify
        return;
      }
      await repo.save(pending);
      return;
    }
    await repo.save(
      repo.create({ employeeId: e.id, type, oldValue, newValue, effectiveDate, basis, createdById: user.id }),
    );
  }

  private hireBasis(e: Employee) {
    if (!e.hireOrderNumber && !e.hireOrderDate) return '';
    return `${e.hireOrderDocName || 'наказ'} про прийняття на роботу${e.hireOrderNumber ? ` № ${e.hireOrderNumber}` : ''}${e.hireOrderDate ? ` від ${formatUa(e.hireOrderDate)} р.` : ''}`;
  }

  private dismissalBasis(e: Employee) {
    if (!e.dismissalOrderNumber && !e.dismissalOrderDate) return '';
    return `${e.dismissalOrderDocName || 'наказ'} про звільнення${e.dismissalOrderNumber ? ` № ${e.dismissalOrderNumber}` : ''}${e.dismissalOrderDate ? ` від ${formatUa(e.dismissalOrderDate)} р.` : ''}`;
  }

  private documents(m: EntityManager, list: NonNullable<CreateEmployeeDto['militaryDocuments']>, employeeId?: string) {
    return list
      .filter((d) => d.type || d.number || d.series)
      .map((d, i) => {
        // an electronic document is identified by the time it was generated, not by a number
        const electronic = isElectronicDocType(d.type);
        return m.getRepository(MilitaryDocument).create({
          ...(employeeId ? { employeeId } : {}),
          sortOrder: i,
          type: d.type?.trim() ?? '',
          series: electronic ? '' : (d.series?.trim().toUpperCase() ?? ''),
          number: electronic ? '' : (d.number?.trim() ?? ''),
          issuedBy: d.issuedBy?.trim() ?? '',
          issuedAt: d.issuedAt || null,
          generatedDate: d.generatedDate || null,
          generatedTime: d.generatedTime?.trim() ?? '',
        });
      });
  }

  private educationRows(m: EntityManager, list: NonNullable<CreateEmployeeDto['educations']>, employeeId?: string) {
    return list
      .filter((d) => d.level?.trim() || d.institution?.trim() || d.specialty?.trim() || d.document?.trim())
      .map((d, i) =>
        m.getRepository(EmployeeEducation).create({
          ...(employeeId ? { employeeId } : {}),
          sortOrder: i,
          level: d.level?.trim() ?? '',
          institution: d.institution?.trim() ?? '',
          specialty: d.specialty?.trim() ?? '',
          document: d.document?.trim() ?? '',
          documentDate: d.documentDate || null,
        }),
      );
  }

  private positionRows(m: EntityManager, list: NonNullable<CreateEmployeeDto['positions']>, employeeId?: string) {
    return list
      .filter((p) => p.position?.trim())
      .map((p) =>
        m.getRepository(EmployeePosition).create({
          ...(employeeId ? { employeeId } : {}),
          position: p.position.trim(),
          department: p.department?.trim() ?? '',
          since: p.since || null,
          orderDocName: p.orderDocName?.trim() ?? '',
          orderNumber: p.orderNumber?.trim() ?? '',
          orderDate: p.orderDate || null,
        }),
      );
  }

  private normalize(data: Partial<Record<keyof Employee, unknown>>) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      if (NULLABLE_DATES.has(key as keyof Employee)) out[key] = value || null;
      else if (typeof value === 'string') out[key] = value.trim();
      else out[key] = value;
    }
    if (typeof out.lastName === 'string') out.lastName = capitalizeName(out.lastName);
    if (typeof out.firstName === 'string') out.firstName = capitalizeName(out.firstName);
    if (typeof out.middleName === 'string') out.middleName = capitalizeName(out.middleName);
    if (typeof out.vos === 'string') out.vos = normalizeVos(out.vos);
    if (typeof out.phone === 'string') out.phone = normalizePhone(out.phone);
    return out;
  }

  /**
   * Employees (of the scope) without a TCK whose military document was issued by this TCK — when a TCK is added
   * to the directory, they are offered to get it in their cards.
   */
  async tckMatches(tckId: string, scope: Scope = null): Promise<TckMatchView[]> {
    const tck = await this.dataSource.getRepository(Tck).findOneBy({ id: tckId });
    if (!tck) throw new NotFoundException('ТЦК не знайдено');
    const candidates = await this.repo.find({
      where: { tckId: IsNull(), ...(scope ? { legalEntityId: scope } : {}) },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });
    const today = todayIso();
    return candidates
      .filter((e) => !e.dismissalDate || e.dismissalDate > today)
      .map((e) => ({
        e,
        doc: (e.militaryDocuments ?? []).find((d) => d.issuedBy && matchTck(d.issuedBy, [tck]) === tck.id),
      }))
      .filter((x) => !!x.doc)
      .map(({ e, doc }) => ({
        id: e.id,
        fullName: `${e.lastName} ${e.firstName} ${e.middleName}`.trim(),
        issuedBy: doc!.issuedBy,
      }));
  }

  /** Fills in the TCK of the chosen employees (each through update(): history, journal, quota). */
  async assignTck(tckId: string, employeeIds: string[], user: AuthUser, scope: Scope = null) {
    const allowed = new Set((await this.tckMatches(tckId, scope)).map((x) => x.id));
    let assigned = 0;
    for (const id of employeeIds) {
      if (!allowed.has(id)) continue;
      await this.update(id, { tckId } as UpdateEmployeeDto, user);
      assigned++;
    }
    return { assigned };
  }

  /**
   * Contacts, addresses, the passport and the TCK — the old and the new value with the day the change happened.
   * The TCK keeps «на обліку з» of the previous one too.
   */
  private async recordHistory(
    m: EntityManager,
    before: Employee,
    after: Employee,
    effectiveDate: IsoDate,
    basis: string,
    user: AuthUser,
  ) {
    const rows: Partial<EmployeeFieldHistory>[] = [];
    for (const field of HISTORY_CONTACT_FIELDS) {
      if ((before[field] ?? '') !== (after[field] ?? '')) {
        rows.push({ field, oldValue: before[field] ?? '', newValue: after[field] ?? '', effectiveDate });
      }
    }
    const oldPassport = passportText(before);
    const newPassport = passportText(after);
    if (oldPassport !== newPassport)
      rows.push({ field: 'passport', oldValue: oldPassport, newValue: newPassport, effectiveDate });
    if ((before.tckId ?? null) !== (after.tckId ?? null)) {
      rows.push({
        field: 'tck',
        oldValue: before.tck?.name ?? '',
        newValue: after.tck?.name ?? '',
        effectiveDate: after.tckRegisteredAt ?? effectiveDate,
        oldEffectiveDate: before.tckRegisteredAt ?? null,
      });
    }
    if (!rows.length) return;
    const repo = m.getRepository(EmployeeFieldHistory);
    await repo.save(rows.map((r) => repo.create({ ...r, employeeId: after.id, basis, createdById: user.id })));
  }

  /** The notice about the dismissal of each dismissed employee: the letter it went in, or the deadline. */
  private async dismissalNotices(ids: string[], deadlineDays: number, employees: Employee[]) {
    const out = new Map<string, DismissalNoticeView>();
    if (!ids.length) return out;
    const byId = new Map(employees.map((e) => [e.id, e]));
    const rows = await this.changeRepo.find({
      where: { employeeId: In(ids), type: 'DISMISSAL' },
      relations: { letter: true },
      order: { createdAt: 'DESC' },
    });
    for (const c of rows) {
      if (out.has(c.employeeId) || c.skipped) continue;
      out.set(
        c.employeeId,
        c.letter
          ? { status: c.letter.status === 'SENT' ? 'SENT' : 'IN_LETTER', letterNumber: c.letter.number, deadline: null }
          : {
              status: 'PENDING',
              letterNumber: null,
              deadline: notificationDeadline(c.type, c.effectiveDate, byId.get(c.employeeId), deadlineDays),
            },
      );
    }
    return out;
  }

  private async pendingCountsByEmployee() {
    const rows = await this.changeRepo
      .createQueryBuilder('c')
      .select('c.employeeId', 'employeeId')
      .addSelect('COUNT(*)::int', 'count')
      .where('c.letterId IS NULL AND c.skipped = false')
      .groupBy('c.employeeId')
      .getRawMany<EmployeeCountRow>();
    return new Map(rows.map((r) => [r.employeeId, r.count]));
  }

  private log(
    m: EntityManager,
    entityId: string,
    action: AuditAction,
    diff: Record<string, [unknown, unknown]>,
    user: AuthUser,
  ) {
    return this.auditService.log('employee', entityId, action, diff, user, m);
  }
}
