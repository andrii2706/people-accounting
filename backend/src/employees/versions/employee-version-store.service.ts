import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import { todayIso } from '../../common/utils/dates.utils.js';
import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { EmployeeSnapshot, VersionCaptureOptions } from '../../shared/interfaces/employee-version.interface.js';
import { EmployeeVersion } from '../entities/employee-version.entity.js';
import type { Employee } from '../entities/employee.entity.js';
import { changedFields, pickAsOf, snapshotOf } from './utils/employee-version.utils.js';

type Author = Pick<AuthUser, 'id' | 'fullName'> | null;

/** Day of a timestamp in the calendar the dates of the cards are kept in. */
const dayOf = (at: Date | string | null | undefined): IsoDate => {
  const d = at ? new Date(at) : null;
  const iso = d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : todayIso();
  return iso > todayIso() ? todayIso() : iso;
};

/**
 * The versions of the employee cards: written by every save of a card (EmployeesService), read by «Дані станом на
 * дату», the restore and the lists on a past date. Only ever adds rows.
 */
@Injectable()
export class EmployeeVersionStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private repo(m?: EntityManager) {
    return (m ?? this.dataSource.manager).getRepository(EmployeeVersion);
  }

  /** The latest saved version of the card. */
  async latest(employeeId: string, m?: EntityManager): Promise<EmployeeVersion | null> {
    const [last] = await this.repo(m).find({ where: { employeeId }, order: { number: 'DESC' }, take: 1 });
    return last ?? null;
  }

  /**
   * A card that has no version yet (it was saved before the versions appeared) gets its first one — the data as
   * they are now, in force since the card was last changed. Called before the first tracked change and at the
   * first read; does nothing when a version exists.
   */
  async ensureBaseline(employee: Employee, m?: EntityManager): Promise<void> {
    if (await this.latest(employee.id, m)) return;
    const repo = this.repo(m);
    try {
      await repo.save(
        repo.create({
          employeeId: employee.id,
          number: 1,
          source: 'BASELINE',
          effectiveDate: dayOf(employee.updatedAt ?? employee.createdAt),
          data: snapshotOf(employee),
          changedFields: [],
          createdById: null,
          createdByName: '',
        }),
      );
    } catch (err) {
      // two first reads at once: the other one has written the baseline (unique employee + number).
      // Inside a transaction the error must surface — the transaction is already broken.
      if (m || !(await this.latest(employee.id))) throw err;
    }
  }

  /**
   * A save of the card: adds a version when the data differ from the latest one (a save that changed nothing
   * leaves no version). The effective date is never later than today — a version cannot be in force before it exists.
   */
  async capture(
    m: EntityManager,
    employee: Employee,
    user: Author,
    opts: VersionCaptureOptions,
  ): Promise<EmployeeVersion | null> {
    const repo = this.repo(m);
    const data = snapshotOf(employee);
    const last = await this.latest(employee.id, m);
    const changed = last ? changedFields(last.data, data) : [];
    if (last && !changed.length) return null;
    const today = todayIso();
    const effectiveDate = opts.effectiveDate && opts.effectiveDate < today ? opts.effectiveDate : today;
    return repo.save(
      repo.create({
        employeeId: employee.id,
        number: (last?.number ?? 0) + 1,
        source: opts.source,
        effectiveDate,
        basis: (opts.basis ?? '').trim(),
        reason: (opts.reason ?? '').trim(),
        restoredFromId: opts.restoredFromId ?? null,
        auditLogId: opts.auditLogId ?? null,
        data,
        changedFields: changed,
        createdById: user?.id ?? null,
        createdByName: (user?.fullName ?? '').slice(0, 200),
      }),
    );
  }

  /** All versions of the card, the latest first. */
  list(employeeId: string, take?: number): Promise<EmployeeVersion[]> {
    return this.repo().find({ where: { employeeId }, order: { number: 'DESC' }, ...(take ? { take } : {}) });
  }

  one(employeeId: string, id: string): Promise<EmployeeVersion | null> {
    return this.repo().findOne({ where: { id, employeeId } });
  }

  byNumber(employeeId: string, number: number): Promise<EmployeeVersion | null> {
    return this.repo().findOne({ where: { employeeId, number } });
  }

  /** Which version each entry of «Історія змін» produced: audit entry id → version. */
  async byAuditEntries(
    employeeId: string,
    auditLogIds: string[],
  ): Promise<Map<string, { id: string; number: number }>> {
    if (!auditLogIds.length) return new Map();
    const rows = await this.repo().find({
      where: { employeeId, auditLogId: In(auditLogIds) },
      select: { id: true, number: true, auditLogId: true },
    });
    return new Map(rows.map((v) => [v.auditLogId!, { id: v.id, number: v.number }]));
  }

  /**
   * The data of many cards as they were on the date (the lists on a past date): employee id → snapshot.
   * A card without a version saved by then is not in the result — the caller keeps its current data.
   */
  async snapshotsAsOf(employeeIds: string[], on: IsoDate): Promise<Map<string, EmployeeSnapshot>> {
    const out = new Map<string, EmployeeSnapshot>();
    if (!employeeIds.length) return out;
    const meta = await this.repo().find({
      where: { employeeId: In(employeeIds) },
      select: { id: true, employeeId: true, number: true, effectiveDate: true },
    });
    const byEmployee = new Map<string, typeof meta>();
    for (const v of meta) byEmployee.set(v.employeeId, [...(byEmployee.get(v.employeeId) ?? []), v]);
    const wanted = [...byEmployee.values()].map((list) => pickAsOf(list, on)!.version.id);
    if (!wanted.length) return out;
    const rows = await this.repo().find({ where: { id: In(wanted) } });
    for (const v of rows) out.set(v.employeeId, v.data);
    return out;
  }
}
