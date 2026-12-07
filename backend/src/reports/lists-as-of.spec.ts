import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HR } from '../../test/fixtures.js';
import { wire } from '../../test/wiring.js';
import { Tck } from '../dictionaries/tck.entity.js';
import type { UpdateEmployeeDto } from '../employees/employees.dto.js';
import { EmployeesService } from '../employees/employees.service.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { EmployeeVersionStore } from '../employees/versions/employee-version-store.service.js';
import type { ListDocumentsService } from './lists/list-documents.service.js';
import { ReportsService } from './reports.service.js';

/**
 * The lists on a past date take the data of the cards from the versions saved by then — not from what the cards
 * say today.
 */
let w: ReturnType<typeof wire>;
let employees: EmployeesService;
let reports: ReportsService;
const day = (iso: string) => vi.setSystemTime(new Date(`${iso}T10:00:00Z`));
const cellsOf = (rows: { employeeId: string; cells: string[] }[], id: string) =>
  rows.find((r) => r.employeeId === id)?.cells.join(' | ') ?? '';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  day('2026-10-01');
  w = wire();
  const store = new EmployeeVersionStore(w.db.dataSource as never);
  employees = new EmployeesService(
    w.db.getRepository(Employee) as never,
    w.db.getRepository(EmployeeChange) as never,
    w.db.getRepository(AuditLog) as never,
    w.db.dataSource as never,
    w.org,
    w.audit,
    w.legalEntities,
    undefined,
    undefined,
    store,
  );
  reports = new ReportsService(
    w.db.getRepository(Employee) as never,
    w.db.getRepository(EmployeeChange) as never,
    w.db.getRepository(Tck) as never,
    w.org,
    w.legalEntities,
    {} as ListDocumentsService,
    store,
  );
});

afterEach(() => vi.useRealTimers());

describe('ReportsService.lists на минулу дату', () => {
  it('прізвище й адреса — якими були на дату; на сьогодні — поточні', async () => {
    const e = w.seedEmployee({ passportType: 'ID_CARD', tckId: 't1' });
    const untouched = w.seedEmployee({ passportType: 'ID_CARD', lastName: 'Незмінний', personnelNumber: '008' });
    day('2026-11-01');
    await employees.update(
      e.id,
      {
        lastName: 'Тестовий',
        registeredAddress: 'м. Тестове, вул. Нова, 9',
        tckId: 't2',
      } as unknown as UpdateEmployeeDto,
      HR,
    );
    day('2026-12-01');

    const then = await reports.lists('2026-10-15');
    expect(cellsOf(then.rows, e.id)).toContain('Вигаданий');
    expect(cellsOf(then.rows, e.id)).toContain('вул. Уявна, 1');
    expect(cellsOf(then.rows, e.id)).toContain('Шевченківський РТЦК та СП');
    expect(then.rows.find((r) => r.employeeId === e.id)?.tckId).toBe('t1');
    // a card without versions keeps its current data
    expect(cellsOf(then.rows, untouched.id)).toContain('Незмінний');

    const now = await reports.lists('2026-12-01');
    expect(cellsOf(now.rows, e.id)).toContain('Тестовий');
    expect(cellsOf(now.rows, e.id)).toContain('вул. Нова, 9');
    expect(cellsOf(now.rows, e.id)).toContain('Франківський РТЦК та СП');
  });

  it('знятий з обліку пізніше — у списках на ранішу дату ще є', async () => {
    const e = w.seedEmployee({ passportType: 'ID_CARD' });
    day('2026-11-01');
    await employees.update(e.id, { militaryRegistered: false } as unknown as UpdateEmployeeDto, HR);
    day('2026-12-01');
    expect((await reports.lists('2026-10-15')).rows.map((r) => r.employeeId)).toContain(e.id);
    expect((await reports.lists('2026-12-01')).rows.map((r) => r.employeeId)).not.toContain(e.id);
  });
});
