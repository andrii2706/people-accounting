import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../../test/fake-db.js';
import { HR, ORG, person } from '../../../test/fixtures.js';
import { AuditService } from '../../audit/audit.service.js';
import { Tck } from '../../dictionaries/tck.entity.js';
import type { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import type { OrganizationService } from '../../organization/organization.service.js';
import { EmployeesService } from '../employees.service.js';
import { AuditLog } from '../entities/audit-log.entity.js';
import { EmployeeChange } from '../entities/employee-change.entity.js';
import { Employee } from '../entities/employee.entity.js';
import { historyEntries } from '../utils/history.utils.js';
import { EmployeeRulesService } from './employee-rules.service.js';
import { AcknowledgeRulesDto } from './employee-rules.dto.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

let db: FakeDb;
let employees: EmployeesService;
let service: EmployeeRulesService;

const cards = () => db.getRepository<Employee>(Employee);
const textOf = async (buffer: Buffer) =>
  ((await (await JSZip.loadAsync(buffer)).file('word/document.xml')?.async('string')) ?? '').replace(/<[^>]+>/g, '');

beforeEach(() => {
  db = new FakeDb();
  db.getRepository(LegalEntity).seed({ id: 'le1', fullName: 'ТОВ «Вигадана компанія»', shortName: '' } as never);
  db.getRepository(Tck).seed({ id: 't1', name: 'Вигаданий РТЦК та СП' } as never);
  const entities = {
    resolveForEmployee: async (id?: string | null) => id || 'le1',
    get: async (id: string) => ({ id }),
    requisites: async () => ({ fullName: 'ТОВ «Вигадана компанія»', shortName: '' }),
  } as unknown as LegalEntitiesService;
  employees = new EmployeesService(
    cards() as never,
    db.getRepository(EmployeeChange) as never,
    db.getRepository(AuditLog) as never,
    db.dataSource as never,
    { get: async () => ORG } as unknown as OrganizationService,
    new AuditService(db.getRepository(AuditLog) as never),
    entities,
    undefined,
    { recalc: vi.fn() } as never,
  );
  service = new EmployeeRulesService(cards() as never, employees, entities);
  cards().seed(
    { id: 'e1', ...person({ lastName: 'Вигаданий', rulesAcknowledgedAt: null }) } as never,
    { id: 'e2', ...person({ lastName: 'Ознайомлений', rulesAcknowledgedAt: '2026-01-10' }) } as never,
    {
      id: 'e3',
      ...person({ lastName: 'Незареєстрований', rulesAcknowledgedAt: null, militaryRegistered: false }),
    } as never,
    { id: 'e4', ...person({ lastName: 'Абетковий', rulesAcknowledgedAt: null }) } as never,
  );
});

describe('позначка «Ознайомлений з правилами військового обліку»', () => {
  it('через звичайне збереження картки: у журналі й історії з назвою поля, повідомлення ТЦК не породжує', async () => {
    const result = await service.acknowledge(['e1', 'e2'], '2026-01-10', HR);
    expect(result).toEqual({ updated: 1, unchanged: 1 });
    expect(cards().rows.find((e) => e.id === 'e1')?.rulesAcknowledgedAt).toBe('2026-01-10');
    expect(db.getRepository(EmployeeChange).rows).toHaveLength(0);
    const log = db.getRepository<AuditLog>(AuditLog).rows.find((r) => r.action === 'UPDATE' && r.entityId === 'e1');
    expect(log?.diff).toEqual({ rulesAcknowledgedAt: [null, '2026-01-10'] });
    const [entry] = historyEntries([log as AuditLog], new Map(), 'M');
    expect(entry.changes).toEqual([
      {
        field: 'rulesAcknowledgedAt',
        label: 'Ознайомлений з правилами військового обліку',
        from: '—',
        to: '10.01.2026',
      },
    ]);
  });

  it('після позначки попередження RULES_NOT_ACKNOWLEDGED зникає з картки', async () => {
    const before = await employees.get('e1');
    expect(before.derived.warnings.map((w) => w.code)).toContain('RULES_NOT_ACKNOWLEDGED');
    await service.acknowledge(['e1'], '2026-12-01', HR);
    const after = await employees.get('e1');
    expect(after.derived.warnings.map((w) => w.code)).not.toContain('RULES_NOT_ACKNOWLEDGED');
  });

  it('DTO: дата обов’язкова й не в майбутньому, працівники — uuid', async () => {
    const errors = async (body: object) =>
      (await validate(plainToInstance(AcknowledgeRulesDto, body))).map((e) => e.property);
    const id = '11111111-1111-4111-8111-111111111111';
    expect(await errors({ employeeIds: [id], rulesAcknowledgedAt: '2026-01-10' })).toEqual([]);
    expect(await errors({ employeeIds: [id], rulesAcknowledgedAt: '2999-01-01' })).toEqual(['rulesAcknowledgedAt']);
    expect(await errors({ employeeIds: [id] })).toEqual(['rulesAcknowledgedAt']);
    expect(await errors({ employeeIds: [], rulesAcknowledgedAt: '2026-01-10' })).toEqual(['employeeIds']);
    expect(await errors({ employeeIds: ['x'], rulesAcknowledgedAt: '2026-01-10' })).toEqual(['employeeIds']);
  });
});

describe('аркуш ознайомлення', () => {
  it('без вибору — усі на обліку, хто ще не ознайомлений, за прізвищем', async () => {
    const text = await textOf(await service.sheet('le1', null, '2026-12-14'));
    expect(text).toMatch(/1Абетковий.*2Вигаданий/);
    expect(text).not.toContain('Ознайомлений Петро');
    expect(text).not.toContain('Незареєстрований');
  });

  it('вибрані — з датою, якщо вже ознайомлені; нікого — відмова; різні юрособи — відмова', async () => {
    const text = await textOf(await service.sheet(null, ['e2'], '2026-12-14'));
    expect(text).toContain('Ознайомлений Петро Іванович10.01.2026');
    await service.acknowledge(['e1', 'e4'], '2026-12-01', HR);
    await expect(service.sheet('le1', null, '2026-12-14')).rejects.toThrow('усі, хто на обліку, вже ознайомлені');
    cards().seed({ id: 'e5', ...person({ legalEntityId: 'le2' }) } as never);
    await expect(service.sheet(null, ['e1', 'e5'])).rejects.toThrow('однієї юридичної особи');
  });
});
