import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource, IsNull, Not } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { blindIndex } from '../../common/crypto/field-encryption.js';
import { todayIso } from '../../common/utils/dates.utils.js';
import { fieldErrors, flattenValidationErrors } from '../../common/validators/validators.js';
import { Tck } from '../../dictionaries/tck.entity.js';
import { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import type { FieldError, IsoDate } from '../../shared/interfaces/common.interface.js';
import type {
  EmployeeSnapshot,
  SnapshotField,
  VersionCardView,
  VersionSummary,
} from '../../shared/interfaces/employee-version.interface.js';
import { FIELD_LABELS } from '../employees.constants.js';
import { UpdateEmployeeDto } from '../employees.dto.js';
import { EmployeesService } from '../employees.service.js';
import type { EmployeeVersion } from '../entities/employee-version.entity.js';
import { Employee } from '../entities/employee.entity.js';
import { EmployeeVersionStore } from './employee-version-store.service.js';
import {
  NOTHING_TO_RESTORE,
  VERSION_NOT_FOUND,
  VERSION_SOURCE_LABELS,
  VERSIONS_SHOWN,
} from './employee-versions.constants.js';
import type { RestoreVersionDto } from './employee-versions.dto.js';
import {
  changedFields,
  isRestorable,
  pickAsOf,
  pickFields,
  restorePayload,
  sameSnapshot,
  snapshotOf,
  type SnapshotFormat,
  versionChanges,
  versionSections,
} from './utils/employee-version.utils.js';

const label = (field: string) => FIELD_LABELS[field] ?? field;

/**
 * «Дані станом на дату» and «Повернути попередні дані» of an employee card. Reads the versions the saves leave
 * (EmployeeVersionStore); a restore is an ordinary save of the card with the data of a version — a new version,
 * the same checks and the same consequences (TCK notices, history, quota).
 */
@Injectable()
export class EmployeeVersionsService {
  constructor(
    private readonly employees: EmployeesService,
    private readonly store: EmployeeVersionStore,
    private readonly audit: AuditService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** The card now, with its first version written when it has none yet. */
  private async card(employeeId: string) {
    const employee = await this.employees.findEntity(employeeId);
    await this.store.ensureBaseline(employee);
    return { employee, current: snapshotOf(employee) };
  }

  private async format(): Promise<SnapshotFormat> {
    const [tcks, entities] = await Promise.all([
      this.dataSource.getRepository(Tck).find({ select: { id: true, name: true } }),
      this.dataSource.getRepository(LegalEntity).find({ select: { id: true, fullName: true, shortName: true } }),
    ]);
    return {
      names: new Map([
        ...tcks.map((t): [string, string] => [t.id, t.name]),
        ...entities.map((e): [string, string] => [e.id, e.shortName || e.fullName]),
      ]),
    };
  }

  private summary(v: EmployeeVersion, all: EmployeeVersion[], current: EmployeeSnapshot): VersionSummary {
    return {
      id: v.id,
      number: v.number,
      source: v.source,
      sourceLabel: VERSION_SOURCE_LABELS[v.source] ?? v.source,
      effectiveDate: v.effectiveDate,
      basis: v.basis,
      reason: v.reason,
      restoredFromNumber: v.restoredFromId ? (all.find((x) => x.id === v.restoredFromId)?.number ?? null) : null,
      changedFields: (v.changedFields ?? []).map(label),
      createdAt: v.createdAt,
      createdByName: v.createdByName,
      current: sameSnapshot(v.data, current),
    };
  }

  /** The saved versions of the card, the latest first. */
  async list(employeeId: string): Promise<VersionSummary[]> {
    const { current } = await this.card(employeeId);
    const all = await this.store.list(employeeId, VERSIONS_SHOWN);
    return all.map((v) => this.summary(v, all, current));
  }

  private async view(
    employee: Employee,
    current: EmployeeSnapshot,
    version: EmployeeVersion,
    all: EmployeeVersion[],
    asOf: IsoDate | null,
    exact: boolean,
  ): Promise<VersionCardView> {
    const format = await this.format();
    const previous = all.find((v) => v.number === version.number - 1) ?? null;
    const sections = versionSections(version.data, current, format);
    return {
      employeeId: employee.id,
      fullName: [version.data.lastName, version.data.firstName, version.data.middleName].filter(Boolean).join(' '),
      version: this.summary(version, all, current),
      asOf,
      exact,
      sections,
      differences: sections.reduce((n, s) => n + s.rows.filter((r) => r.changed).length, 0),
      changes: previous ? versionChanges(previous.data, version.data, format) : [],
      previousNumber: previous?.number ?? null,
    };
  }

  /** «Показати дані станом на…»: the card as it was on the date. Journalled as a view of the card (ids only). */
  async asOf(employeeId: string, date: IsoDate, viewer: AuthUser): Promise<VersionCardView> {
    if (date > todayIso()) throw new BadRequestException('Дата ще не настала — оберіть сьогоднішню або ранішу');
    const { employee, current } = await this.card(employeeId);
    const all = await this.store.list(employeeId);
    const picked = pickAsOf(all, date);
    if (!picked) throw new NotFoundException(VERSION_NOT_FOUND);
    await this.audit.log('employee', employeeId, 'VIEW', { version: [null, picked.version.number] }, viewer);
    return this.view(employee, current, picked.version, all, date, picked.exact);
  }

  /** One version: its card, what differs from the card now and what it changed («було → стало»). */
  async get(employeeId: string, versionId: string, viewer: AuthUser): Promise<VersionCardView> {
    const { employee, current } = await this.card(employeeId);
    const all = await this.store.list(employeeId);
    const version = all.find((v) => v.id === versionId);
    if (!version) throw new NotFoundException(VERSION_NOT_FOUND);
    await this.audit.log('employee', employeeId, 'VIEW', { version: [null, version.number] }, viewer);
    return this.view(employee, current, version, all, null, true);
  }

  /**
   * «Повернути попередні дані»: the whole card of the version or only the chosen fields. Saved through the
   * ordinary update of the card — the result is a new version, nothing is removed.
   */
  async restore(employeeId: string, versionId: string, dto: RestoreVersionDto, user: AuthUser) {
    const { employee, current } = await this.card(employeeId);
    const version = await this.store.one(employeeId, versionId);
    if (!version) throw new NotFoundException(VERSION_NOT_FOUND);

    const differing = changedFields(version.data, current).filter(isRestorable);
    if (!differing.length) throw new BadRequestException(NOTHING_TO_RESTORE);
    const fields = dto.fields ? (dto.fields as SnapshotField[]) : differing;
    const unknown = fields.filter((f) => !differing.includes(f));
    if (unknown.length) {
      throw new BadRequestException(
        `Ці поля не відрізняються від поточних даних або їх не можна повернути: ${unknown.map(label).join(', ')}`,
      );
    }

    await this.assertUnique(employee, version.data, fields);
    await this.assertReferences(version.data, fields);
    const payload = await this.validated(current, version.data, fields);

    return this.employees.update(
      employeeId,
      { ...pickFields(payload, fields), changeMeta: dto.changeMeta } as UpdateEmployeeDto,
      user,
      {
        source: 'RESTORE',
        reason: dto.reason.trim(),
        restoredFromId: version.id,
        restoredFromLabel: `версія № ${version.number}`,
      },
    );
  }

  /**
   * The same checks as a save by hand, on the whole card with the restored fields in it (rules look at other
   * fields: the passport type, the hiring date, the rank). What was already wrong in the card before the restore
   * does not stop it — only what the restore itself would break.
   */
  private async validated(current: EmployeeSnapshot, version: EmployeeSnapshot, fields: SnapshotField[]) {
    const errorsOf = async (plain: Record<string, unknown>) => {
      const dto = plainToInstance(UpdateEmployeeDto, structuredClone(plain));
      const errors = flattenValidationErrors(await validate(dto, { whitelist: true }));
      return { dto, errors };
    };
    const key = (e: FieldError) => `${e.field}\u0000${e.message}`;
    const before = new Set((await errorsOf(restorePayload(current, current, []))).errors.map(key));
    const { dto, errors } = await errorsOf(restorePayload(current, version, fields));
    const broken = errors.filter((e) => !before.has(key(e)));
    if (broken.length) throw fieldErrors(broken, UpdateEmployeeDto.name);
    return dto as unknown as Record<string, unknown>;
  }

  /** The RNOKPP and the personnel number belong to one person of the legal entity — a restore must not double them. */
  private async assertUnique(employee: Employee, version: EmployeeSnapshot, fields: SnapshotField[]) {
    const repo = this.dataSource.getRepository(Employee);
    const others = { id: Not(employee.id), legalEntityId: employee.legalEntityId ?? IsNull() };
    if (fields.includes('rnokpp') && version.rnokpp) {
      const taken = await repo.count({ where: { ...others, rnokppHash: blindIndex(version.rnokpp)! } });
      if (taken) {
        throw new ConflictException(
          'Не можна повернути РНОКПП: зараз він записаний у картці іншого працівника цієї юридичної особи. Спершу виправте ту картку.',
        );
      }
    }
    if (fields.includes('personnelNumber') && version.personnelNumber) {
      const taken = await repo.count({
        where: { ...others, personnelNumber: version.personnelNumber, dismissalDate: IsNull() },
      });
      if (taken) {
        throw new ConflictException(
          `Не можна повернути табельний номер ${version.personnelNumber}: зараз його має інший працівник цієї юридичної особи.`,
        );
      }
    }
  }

  /** A TCK removed from the directory since then cannot come back into the card. */
  private async assertReferences(version: EmployeeSnapshot, fields: SnapshotField[]) {
    if (!fields.includes('tckId') || !version.tckId) return;
    const exists = await this.dataSource.getRepository(Tck).count({ where: { id: version.tckId } });
    if (!exists) {
      throw new BadRequestException(
        `ТЦК «${version.tckName || 'з цієї версії'}» більше немає в довіднику — це поле повернути неможливо. Зніміть із нього позначку або додайте ТЦК до довідника.`,
      );
    }
  }
}
