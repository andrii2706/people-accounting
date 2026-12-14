import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { formatUa, todayIso } from '../common/utils/dates.utils.js';
import { buildOperationalReport } from '../documents/builders.js';
import { buildReservationCandidates } from '../documents/reservation-candidates.builder.js';
import { reservationCandidates } from './utils/reservation-candidates.utils.js';
import { ListDocumentsService } from './lists/list-documents.service.js';
import type { RenderedListDocument } from '../shared/interfaces/list-settings.interface.js';
import { deriveEmployee, toMilitaryRecord } from '../employees/utils/employee-view.utils.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { Tck } from '../dictionaries/tck.entity.js';
import { LIST_GROUPS, LIST_SECTIONS, listSection } from '../military/dictionaries.js';
import { hasDeferralAt, listRowStatus, personalListCells } from '../military/personal-list.js';
import { employeeAsOf } from '../military/utils/employee-as-of.utils.js';
import { rankSeniority } from '../military/ranks.js';
import {
  dutyCategory,
  hasMobilizationOrder,
  isEmployedAt,
  isInExtractAt,
  isOnListsAt,
  isOnPersonalListsAt,
  isReservedAt,
  listGroup,
  notificationDeadline,
  operationalRow,
} from '../military/military-logic.js';
import { OrganizationService } from '../organization/organization.service.js';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service.js';
import { entityQuota, quotaStanding } from '../legal-entities/utils/quota.utils.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import type { ListGroup, ListSection, DutyCategory } from '../shared/interfaces/dictionary.interface.js';
import type {
  ListRowView,
  ListsDocxOptions,
  ListsFilter,
  TckExtractSummary,
  TckLetterRef,
} from '../shared/interfaces/report.interface.js';
import type { OperationalRowData } from '../shared/interfaces/document.interface.js';
import type { EntityQuota } from '../shared/interfaces/legal-entity.interface.js';
import type { LetterNumberDate } from '../shared/interfaces/letter.interface.js';
import { OPERATIONAL_REPORT_SINCE } from './reports.constants.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { ChangeNotice } from '../letters/entities/change-notice.entity.js';
import { OPERATIONAL_REPORT_TITLES } from './reports.constants.js';
import { EmployeeVersionStore } from '../employees/versions/employee-version-store.service.js';
import { employeeFromSnapshot } from '../employees/versions/utils/employee-version.utils.js';
import type { OperationalReportData } from '../shared/interfaces/document.interface.js';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectRepository(EmployeeChange) private readonly changes: Repository<EmployeeChange>,
    @InjectRepository(Tck) private readonly tcks: Repository<Tck>,
    private readonly org: OrganizationService,
    private readonly legalEntities: LegalEntitiesService,
    private readonly listDocuments: ListDocumentsService,
    // the saved versions of the cards — the lists on a past date show the data as they were then
    @Optional() private readonly versions?: EmployeeVersionStore,
  ) {}

  /**
   * The cards as they read on the date. On a past date each card that has a version saved by then is replaced by
   * it (the earliest saved one when nothing is that early); a card without versions keeps its current data.
   * Then — on any date, today included — everything dated after the date is dropped (employeeAsOf): a version
   * saved later, or one that already knew of a coming dismissal or transfer, never brings the future in.
   */
  private async asOf(employees: Employee[], date: IsoDate): Promise<Employee[]> {
    if (!employees.length) return employees;
    let cards = employees;
    if (this.versions && date < todayIso()) {
      const snapshots = await this.versions.snapshotsAsOf(
        employees.map((e) => e.id),
        date,
      );
      cards = employees.map((e) => {
        const snapshot = snapshots.get(e.id);
        return snapshot ? employeeFromSnapshot(e, snapshot) : e;
      });
    }
    return cards.map((e) => employeeAsOf(e, date));
  }

  /**
   * The cards of the employees of a legal entity as they read on the date — exactly the cards the lists and the
   * operational report are built from (the statement of the military transport duty reads them too).
   */
  async cardsAsOf(date: IsoDate, legalEntityId: string): Promise<Employee[]> {
    return this.asOf(await this.loadAll(legalEntityId), date);
  }

  /** Employees of one legal entity, or of all of them (null). */
  private loadAll(legalEntityId: string | null = null) {
    return this.employees.find({
      where: legalEntityId ? { legalEntityId } : {},
      relations: { tck: true, familyMembers: true },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });
  }

  /**
   * Column 18: details of notices to the TCK about appointment / transfer / dismissal — every notice entered in the
   * system about an event that happened on or before the date, whatever the date of the letter: a notice about the
   * appointment of 01.07 sent on 02.07 is in the lists on 01.07. A notice about a later event (a dismissal still to
   * come) is not.
   */
  private async positionNotices(ids: string[], date: IsoDate) {
    const texts = new Map<string, string>();
    const lastDates = new Map<string, IsoDate>();
    if (!ids.length) return { texts, lastDates };
    const types = ['HIRE', 'POSITION', 'DISMISSAL'] as const;
    // the changes sent in a letter of the system, and the notices themselves — also those entered by hand
    // (number and date of a notice sent outside the system, with or without a change in the queue)
    const [changes, notices] = await Promise.all([
      this.changes.find({
        where: { employeeId: In(ids), type: In([...types]) },
        relations: { letter: true },
      }),
      this.changes.manager.getRepository(ChangeNotice).find({
        where: { employeeId: In(ids), changeType: In([...types]) },
        relations: { letter: true },
      }),
    ]);
    const items = [
      ...changes.map((c) => ({ employeeId: c.employeeId, type: c.type, letter: c.letter, date: c.effectiveDate })),
      ...notices.map((n) => ({
        employeeId: n.employeeId,
        type: n.changeType,
        letter: n.letter,
        date: n.effectiveDate,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    const seen = new Set<string>();
    const map = new Map<string, string[]>();
    for (const c of items) {
      if (!c.letter || !c.employeeId || c.date > date) continue;
      const key = `${c.employeeId}|${c.letter.id}|${c.type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const about =
        c.type === 'HIRE' ? 'про призначення' : c.type === 'POSITION' ? 'про переведення' : 'про звільнення';
      const text = `${about}: вих. № ${c.letter.number} від ${formatUa(c.letter.date)} р.`;
      map.set(c.employeeId, [...(map.get(c.employeeId) ?? []), text]);
      const last = lastDates.get(c.employeeId);
      if (!last || c.letter.date > last) lastDates.set(c.employeeId, c.letter.date);
    }
    // the appointment (transfer) and the dismissal apart by «/», as the column title puts them
    for (const [k, v] of map) texts.set(k, v.join(' / '));
    return { texts, lastDates };
  }

  /**
   * Changes of each employee that are still waiting for a letter to the TCK. On a past date — without the changes
   * that happened after it.
   */
  private async pendingNoticeCounts(ids: string[], date: IsoDate) {
    const counts = new Map<string, number>();
    if (!ids.length) return counts;
    const past = date < todayIso();
    const rows = await this.changes.find({
      where: { employeeId: In(ids), letterId: IsNull(), skipped: false },
      select: { id: true, employeeId: true, effectiveDate: true },
    });
    for (const c of rows) {
      if (past && c.effectiveDate > date) continue;
      counts.set(c.employeeId, (counts.get(c.employeeId) ?? 0) + 1);
    }
    return counts;
  }

  /**
   * Personal military registration lists (Annex 5) on a date — four separate lists: officers;
   * rank-and-file, sergeants and petty officers; women; conscripts (reservists go into the list of their
   * composition). Records are numbered within each list.
   * `groups` / `onlyIds` narrow it down (extract for specific employees).
   */
  async lists(date: IsoDate = todayIso(), filter: ListsFilter = {}) {
    const { groups = LIST_GROUPS, onlyIds, legalEntityId = null, tckId = null } = filter;
    // an extract (for a TCK, or of chosen people) — only those who still work: no dismissed people in it
    const extract = filter.extract || !!onlyIds?.length || !!tckId;
    const included = extract ? isInExtractAt : isOnPersonalListsAt;
    const all = (await this.asOf(await this.loadAll(legalEntityId), date)).filter(
      (e) =>
        (!onlyIds?.length || onlyIds.includes(e.id)) &&
        (!tckId || e.tckId === tckId) &&
        included(toMilitaryRecord(e), date),
    );
    const ids = all.map((e) => e.id);
    const [notices, pending, org] = await Promise.all([
      this.positionNotices(ids, date),
      this.pendingNoticeCounts(ids, date),
      this.org.get(),
    ]);

    const rows: ListRowView[] = [];
    const counts: Record<DutyCategory, number> = { LIABLE: 0, RESERVIST: 0, CONSCRIPT: 0 };
    for (const e of all) {
      const record = toMilitaryRecord(e);
      const group = listGroup(record);
      if (!group || !groups.includes(group)) continue;
      const category = dutyCategory(record);
      rows.push({
        employeeId: e.id,
        tckId: e.tckId,
        legalEntityId: e.legalEntityId ?? null,
        group,
        section: listSection(group),
        category,
        cells: personalListCells(e, date, notices.texts.get(e.id) ?? ''),
        meta: {
          rankCode: e.rankCode,
          rankOrder: rankSeniority(e),
          birthDate: e.birthDate,
          department: e.department ?? '',
        },
        status: listRowStatus(e, date, {
          mobilizationUntil: org.mobilizationUntil,
          alertDays: org.alertDays,
          pendingNotices: pending.get(e.id) ?? 0,
          lastNoticeDate: notices.lastDates.get(e.id) ?? null,
        }),
      });
      if (category) counts[category]++;
    }
    // list order: officers, soldiers, women, conscripts; alphabetical inside a list (loadAll is sorted by name)
    rows.sort((a, b) => LIST_SECTIONS.indexOf(a.section) - LIST_SECTIONS.indexOf(b.section));
    const numbers = new Map<ListSection, number>();
    for (const row of rows) {
      const n = (numbers.get(row.section) ?? 0) + 1;
      numbers.set(row.section, n);
      row.cells[0] = String(n);
    }
    return { date, rows, counts };
  }

  /**
   * Lists (Annex 5) as .docx. With specific employees or a TCK it is an extract («ВИТЯГ ІЗ СПИСКІВ»):
   * extracts are sent to every TCK about the people registered there.
   */
  async listsDocx(date: IsoDate, options: ListsDocxOptions = {}): Promise<RenderedListDocument> {
    const entityId = await this.legalEntities.forDocument(options.legalEntityId);
    const extract = !!options.onlyIds?.length || !!options.tckId;
    // formed lists (a snapshot) are printed as they were; otherwise — the data on the date
    const rows = options.rows
      ? extract
        ? await this.extractRows(options.rows, date, options)
        : options.rows
      : (await this.lists(date, { ...options, legalEntityId: entityId })).rows;
    if (extract && !rows.length) {
      throw new BadRequestException(
        'У витягу нікого немає: особи цього ТЦК звільнені або не перебувають на обліку — витяг не потрібен',
      );
    }
    const tckName = options.tckId
      ? ((await this.tcks.findOne({ where: { id: options.tckId }, select: { id: true, name: true } }))?.name ?? '')
      : '';
    const doc = await this.listDocuments.render({
      legalEntityId: entityId,
      date,
      rows,
      extract,
      tckName,
      letter: options.letter,
      section: options.section,
    });
    return tckName ? { ...doc, tckName } : doc;
  }

  /** The sheets of every list of the document of these rows (null — a list printed by an own Word template). */
  async listSheets(
    date: IsoDate,
    rows: ListRowView[],
    options: { extract: boolean; legalEntityId: string | null; letter?: LetterNumberDate | null },
  ): Promise<Map<ListSection, number | null>> {
    return this.listDocuments.sheets({
      legalEntityId: await this.legalEntities.forDocument(options.legalEntityId),
      date,
      rows,
      extract: options.extract,
      letter: options.letter,
    });
  }

  /**
   * The rows of formed lists (a snapshot) for an extract: of this TCK / these people, without those dismissed
   * by the date (they stay in the yearly lists, never in an extract).
   */
  async extractRows(rows: ListRowView[], date: IsoDate, filter: Pick<ListsFilter, 'tckId' | 'onlyIds'>) {
    const picked = rows.filter(
      (r) =>
        (!filter.tckId || r.tckId === filter.tckId) &&
        (!filter.onlyIds?.length || filter.onlyIds.includes(r.employeeId)),
    );
    if (!picked.length) return [];
    const dismissed = new Set(
      (
        await this.employees.find({
          where: { id: In([...new Set(picked.map((r) => r.employeeId))]) },
          select: { id: true, dismissalDate: true },
        })
      )
        .filter((e) => e.dismissalDate && e.dismissalDate <= date)
        .map((e) => e.id),
    );
    const kept = picked.filter((r) => !dismissed.has(r.employeeId)).map((r) => ({ ...r, cells: [...r.cells] }));
    // numbered anew inside each list
    const numbers = new Map<ListSection, number>();
    for (const row of kept) {
      const n = (numbers.get(row.section) ?? 0) + 1;
      numbers.set(row.section, n);
      row.cells[0] = String(n);
    }
    return kept;
  }

  /**
   * Extracts overview: every TCK with the number of people in each of the four lists. An extract goes from one
   * legal entity — with several of them and none chosen, a TCK gets a row per legal entity of its people.
   */
  async extracts(date: IsoDate = todayIso(), legalEntityId: string | null = null): Promise<TckExtractSummary[]> {
    const [data, tcks, entities, letters] = await Promise.all([
      // a TCK where only dismissed people are registered gets no extract — it is not in the overview
      this.lists(date, { legalEntityId, extract: true }),
      this.tcks.find({ select: { id: true, name: true } }),
      this.legalEntities.all(),
      this.lastExtractLetters(legalEntityId),
    ]);
    const names = new Map(tcks.map((t) => [t.id, t.name]));
    const entityNames = new Map(entities.map((e) => [e.id, e.shortName || e.fullName]));
    const single = entities.length <= 1 ? (entities[0]?.id ?? null) : null;
    const byKey = new Map<string, TckExtractSummary>();
    for (const row of data.rows) {
      const entityId = legalEntityId ?? row.legalEntityId ?? single;
      const key = `${row.tckId ?? ''}|${entityId ?? ''}`;
      let item = byKey.get(key);
      if (!item) {
        item = {
          tckId: row.tckId,
          tckName: row.tckId ? (names.get(row.tckId) ?? '') : '',
          legalEntityId: entityId,
          legalEntityName: entityId ? (entityNames.get(entityId) ?? '') : '',
          sections: Object.fromEntries(LIST_SECTIONS.map((s) => [s, 0])) as Record<ListSection, number>,
          total: 0,
          lastLetter: row.tckId
            ? (letters.get(extractKey(row.tckId, entityId)) ?? letters.get(row.tckId) ?? null)
            : null,
        };
        byKey.set(key, item);
      }
      item.sections[row.section]++;
      item.total++;
    }
    // people without a TCK go last: an extract cannot be sent anywhere until the TCK is filled in
    return [...byKey.values()].sort((a, b) =>
      !a.tckId
        ? 1
        : !b.tckId
          ? -1
          : a.tckName.localeCompare(b.tckName, 'uk') || a.legalEntityName.localeCompare(b.legalEntityName, 'uk'),
    );
  }

  /**
   * The latest registered extract to each TCK — by the TCK and by the TCK and its legal entity (of one legal
   * entity, or of all of them).
   */
  private async lastExtractLetters(legalEntityId: string | null): Promise<Map<string, TckLetterRef>> {
    const qb = this.employees.manager
      .getRepository(OutgoingLetter)
      .createQueryBuilder('l')
      .select(['l.id', 'l.number', 'l.date', 'l.status', 'l.tckId', 'l.legalEntityId'])
      .where(`l.type = 'LISTS' AND l."tckId" IS NOT NULL AND (l.params->>'byTck') = 'true'`)
      .orderBy('l.date', 'DESC')
      .addOrderBy('l.sequence', 'DESC');
    if (legalEntityId) qb.andWhere('l."legalEntityId" = :legalEntityId', { legalEntityId });
    const out = new Map<string, TckLetterRef>();
    for (const l of await qb.getMany()) {
      if (!l.tckId) continue;
      const ref = { id: l.id, number: l.number, date: l.date, status: l.status };
      if (!out.has(l.tckId)) out.set(l.tckId, ref);
      const key = extractKey(l.tckId, l.legalEntityId);
      if (!out.has(key)) out.set(key, ref);
    }
    return out;
  }

  /** Operational registration report (Annex 12) — formulas OCL!D12:I16. */
  async operational(date: IsoDate = todayIso(), legalEntityId: string | null = null): Promise<OperationalReportData> {
    // the same cards as in the lists on the date: the data as they were then, nothing dated later
    const all = await this.asOf(await this.loadAll(legalEntityId), date);
    const rows = new Map<string, OperationalRowData>(
      ['1.1', '1.2', '1.3', '2.'].map((code) => [
        code,
        {
          code,
          title: OPERATIONAL_REPORT_TITLES[code],
          total: 0,
          mobilizationOrders: 0,
          reserved: 0,
          other: 0,
          hiredSince2020: 0,
          dismissedSince2020: 0,
        },
      ]),
    );

    for (const e of all) {
      const r = toMilitaryRecord(e);
      if (!isOnListsAt(r, date)) continue;
      const group = listGroup(r);
      if (!group) continue;
      const code = operationalRow(group);
      const row = rows.get(code === '2' ? '2.' : code)!;

      if (e.hireDate && e.hireDate >= OPERATIONAL_REPORT_SINCE && e.hireDate <= date) row.hiredSince2020++;
      if (e.dismissalDate && e.dismissalDate >= OPERATIONAL_REPORT_SINCE && e.dismissalDate <= date)
        row.dismissedSince2020++;

      if (!isEmployedAt(r, date)) continue;
      if (isReservedAt(r, date)) row.reserved++;
      else if (hasMobilizationOrder(r, date)) row.mobilizationOrders++;
      else row.other++;
      row.total++;
    }

    const sub = ['1.1', '1.2', '1.3'].map((c) => rows.get(c)!);
    const sum = (k: keyof OperationalRowData) => sub.reduce((a, r) => a + (r[k] as number), 0);
    const head: OperationalRowData = {
      code: '1.',
      title: OPERATIONAL_REPORT_TITLES['1.'],
      total: sum('total'),
      mobilizationOrders: sum('mobilizationOrders'),
      reserved: sum('reserved'),
      other: sum('other'),
      hiredSince2020: sum('hiredSince2020'),
      dismissedSince2020: sum('dismissedSince2020'),
    };
    return { date, rows: [head, ...sub, rows.get('2.')!] };
  }

  async operationalDocx(date: IsoDate, letter?: LetterNumberDate | null, legalEntityId?: string | null) {
    const entityId = await this.legalEntities.forDocument(legalEntityId);
    const data = await this.operational(date, entityId);
    const [org, responsible] = await Promise.all([
      this.legalEntities.requisites(entityId),
      this.legalEntities.responsible(entityId),
    ]);
    return buildOperationalReport({ date, rows: data.rows, org, responsible, letter });
  }

  /**
   * «Кандидати на бронювання» (A9) on the date as a .docx: the liable employees working then, not reserved and without
   * a deferral in force — of the legal entity of the document (all of them for the main administrator without one).
   */
  async reservationCandidatesDocx(date: IsoDate, legalEntityId?: string | null): Promise<Buffer> {
    const entityId = await this.legalEntities.forDocument(legalEntityId);
    const [cards, settings, org, responsible] = await Promise.all([
      this.loadAll(entityId).then((all) => this.asOf(all, date)),
      this.org.get(),
      this.legalEntities.requisites(entityId),
      this.legalEntities.responsible(entityId),
    ]);
    return buildReservationCandidates({
      date,
      orgName: org.shortName || org.fullName,
      candidates: reservationCandidates(cards, date, settings.mobilizationUntil),
      responsible,
    });
  }

  /** The overview: of one legal entity (scope) or of all of them (the main administrator). */
  async dashboard(date: IsoDate = todayIso(), scope: string | null = null) {
    const [all, org, entities, pending] = await Promise.all([
      this.loadAll(scope),
      this.org.get(),
      this.legalEntities.all(scope),
      this.changes.find({
        where: { letterId: IsNull(), skipped: false, ...(scope ? { employee: { legalEntityId: scope } } : {}) },
        relations: { employee: true },
        select: {
          id: true,
          type: true,
          effectiveDate: true,
          employee: { id: true, hireOrderDate: true, dismissalOrderDate: true },
        },
      }),
    ]);
    const derived = all.map((e) => ({ e, d: deriveEmployee(e, date, org.alertDays) }));
    const employed = derived.filter((x) => x.d.employed);

    const byGroup = Object.fromEntries(LIST_GROUPS.map((g) => [g, 0])) as Record<ListGroup, number>;
    const bySection = Object.fromEntries(LIST_SECTIONS.map((g) => [g, 0])) as Record<ListSection, number>;
    const byCategory: Record<string, number> = { LIABLE: 0, RESERVIST: 0, CONSCRIPT: 0 };
    for (const { d } of derived) {
      if (!d.onLists) continue;
      if (d.listGroup) {
        byGroup[d.listGroup]++;
        bySection[listSection(d.listGroup)]++;
      }
      if (d.dutyCategory) byCategory[d.dutyCategory]++;
    }

    // deferrals in force on the date (a fixed date, or «до завершення мобілізації»)
    const deferrals = employed.filter(({ e }) => hasDeferralAt(e, date, org.mobilizationUntil)).length;

    // reservation quota of every legal entity: percent × its working military-liable men;
    // only its own reservations use the places
    const reserved = employed.filter((x) => x.d.reserved);
    const own = reserved.filter(({ e }) => e.reservedBy !== 'OTHER');
    const standing = all.map((e) => quotaStanding(e, date));
    const quotas: EntityQuota[] = entities.map((entity) => entityQuota(entity, standing, date));
    // the card sums the entities that have a quota; without any quota — just how many are reserved
    const withQuota = quotas.filter((q) => q.quota !== null);
    const quota = withQuota.length ? withQuota.reduce((sum, q) => sum + q.quota!, 0) : null;
    const reservedCompany = withQuota.length ? withQuota.reduce((sum, q) => sum + q.reservedCompany, 0) : own.length;

    const attention = derived
      .filter(({ d }) => d.employed && d.warnings.some((w) => w.level !== 'info'))
      .map(({ e, d }) => ({ id: e.id, fullName: d.fullName, warnings: d.warnings.filter((w) => w.level !== 'info') }))
      .slice(0, 50);

    return {
      date,
      employees: {
        employed: employed.length,
        onLists: derived.filter((x) => x.d.onLists).length,
        mobilized: derived.filter((x) => x.d.mobilized).length,
        reserved: employed.filter((x) => x.d.reserved).length,
      },
      byGroup,
      bySection,
      byCategory,
      deferrals,
      reservation: {
        quota,
        reservedCompany,
        reservedOther: reserved.length - own.length,
        available: withQuota.length ? withQuota.reduce((sum, q) => sum + q.available!, 0) : null,
        exceeded: quotas.some((q) => q.exceeded),
        /** Per legal entity — shown when there are several. */
        entities: quotas,
      },
      mobilizationUntil: org.mobilizationUntil,
      pendingChanges: pending.length,
      overdueChanges: pending.filter(
        (c) => notificationDeadline(c.type, c.effectiveDate, c.employee, org.notifyDeadlineDays) < date,
      ).length,
      attention,
      // at least one legal entity with a head and a responsible person — the documents need them
      organizationConfigured: entities.some((e) => e.headName && e.responsibleName),
    };
  }
}

/** The key of the extracts of a TCK from one legal entity. */
const extractKey = (tckId: string, legalEntityId: string | null | undefined) => `${tckId}|${legalEntityId ?? ''}`;
