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
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { MARK_DISMISSED } from '../military/personal-list.js';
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

/**
 * The case reported by the owner: a person hired on 01.07.2026 (order № 6к of 29.06.2026) and dismissed on
 * 31.08.2026 (order № 13к), notices to the TCK of 02.07.2026 and 01.09.2026. The lists on a date never show
 * what happened after it — in any column.
 */
describe('ReportsService.lists: станом на дату — без майбутнього (графи 17 і 18)', () => {
  const POSITION = 16;
  const NOTICES = 17;
  const HIRED = 'Заступник директора, з 01.07.2026 р., наказ № 6к від 29.06.2026 р.';
  const DISMISSED = 'звільнений 31.08.2026 р., наказ № 13к від 31.08.2026 р.';
  const HIRE_NOTICE = 'про призначення: вих. № 20260702-01 від 02.07.2026 р.';
  const DISMISSAL_NOTICE = 'про звільнення: вих. № 20260901-01 від 01.09.2026 р.';

  function deputy() {
    const e = w.seedEmployee({
      lastName: 'Уявний',
      passportType: 'ID_CARD',
      position: 'заступник директора',
      positionSince: '2026-07-01',
      positionOrder: 'наказ № 6к від 29.06.2026 р.',
      hireDate: '2026-07-01',
      hireOrderNumber: '6к',
      hireOrderDate: '2026-06-29',
      dismissalDate: '2026-08-31',
      dismissalOrderNumber: '13к',
      dismissalOrderDate: '2026-08-31',
    });
    w.db.getRepository(OutgoingLetter).seed(
      {
        id: 'l-hire',
        number: '20260702-01',
        date: '2026-07-02',
        type: 'CHANGE_NOTICE',
        year: 2026,
        sequence: 1,
      } as never,
      {
        id: 'l-dismissal',
        number: '20260901-01',
        date: '2026-09-01',
        type: 'CHANGE_NOTICE',
        year: 2026,
        sequence: 2,
      } as never,
    );
    w.db
      .getRepository(EmployeeChange)
      .seed(
        { employeeId: e.id, type: 'HIRE', effectiveDate: '2026-07-01', letterId: 'l-hire' } as never,
        { employeeId: e.id, type: 'DISMISSAL', effectiveDate: '2026-08-31', letterId: 'l-dismissal' } as never,
      );
    return e;
  }
  const rowOf = async (date: string, id: string, filter = {}) =>
    (await reports.lists(date, filter)).rows.find((r) => r.employeeId === id);

  it('на 01.07.2026: працює, без звільнення; повідомлення про призначення внесено — воно у графі 18', async () => {
    const e = deputy();
    day('2026-12-07');
    const row = (await rowOf('2026-07-01', e.id))!;
    expect(row.cells[POSITION]).toBe(HIRED);
    expect(row.cells[NOTICES]).toBe(HIRE_NOTICE);
    expect(row.cells.join(' | ')).not.toMatch(/звільнен|Звільнено|13к|20260901|08\.2026|09\.2026/);
    expect(row.status.lastNoticeDate).toBe('2026-07-02');
    // the same rows go into an extract: the person still works on the date
    expect((await rowOf('2026-07-01', e.id, { onlyIds: [e.id] }))?.cells[POSITION]).toBe(HIRED);
  });

  it('на 30.06.2026 особи у списках ще немає', async () => {
    const e = deputy();
    day('2026-12-07');
    expect(await rowOf('2026-06-30', e.id)).toBeUndefined();
  });

  it('на 02.07.2026: повідомлення про призначення вже є, про звільнення — ні', async () => {
    const e = deputy();
    day('2026-12-07');
    const row = (await rowOf('2026-07-02', e.id))!;
    expect(row.cells[POSITION]).toBe(HIRED);
    expect(row.cells[NOTICES]).toBe(HIRE_NOTICE);
    expect(row.status.lastNoticeDate).toBe('2026-07-02');
  });

  it('на 30.08.2026 ще працює; на 31.08.2026 (день звільнення) — звільнений, з повідомленням про звільнення', async () => {
    const e = deputy();
    day('2026-12-07');
    const before = (await rowOf('2026-08-30', e.id))!;
    expect(before.cells[POSITION]).toBe(HIRED);
    expect(before.cells[NOTICES]).toBe(HIRE_NOTICE);

    const on = (await rowOf('2026-08-31', e.id))!;
    expect(on.cells[POSITION]).toBe(`${HIRED} / ${DISMISSED}`);
    expect(on.cells[NOTICES]).toBe(`${HIRE_NOTICE} / ${DISMISSAL_NOTICE}; ${MARK_DISMISSED}`);
    // an extract has only those who work after the date
    expect(await rowOf('2026-08-30', e.id, { onlyIds: [e.id] })).toBeDefined();
    expect(await rowOf('2026-08-31', e.id, { onlyIds: [e.id] })).toBeUndefined();
  });

  it('на 01.09.2026: звільнення й обидва повідомлення', async () => {
    const e = deputy();
    day('2026-12-07');
    const row = (await rowOf('2026-09-01', e.id))!;
    expect(row.cells[POSITION]).toBe(`${HIRED} / ${DISMISSED}`);
    expect(row.cells[NOTICES]).toBe(`${HIRE_NOTICE} / ${DISMISSAL_NOTICE}; ${MARK_DISMISSED}`);
    expect(row.status.lastNoticeDate).toBe('2026-09-01');
  });

  it('звільнення, заплановане наперед, не видно й у списках на сьогодні', async () => {
    const e = deputy();
    day('2026-07-15');
    const row = (await rowOf('2026-07-15', e.id))!;
    expect(row.cells[POSITION]).toBe(HIRED);
    expect(row.cells[NOTICES]).toBe(HIRE_NOTICE);
  });

  it('посада — та, яку особа обіймала на дату; пізніші переведення не видно', async () => {
    const e = w.seedEmployee({
      lastName: 'Уявний',
      passportType: 'ID_CARD',
      position: 'директор',
      positionSince: '2026-09-01',
      positionOrder: 'наказ № 9к від 28.08.2026 р.',
      hireDate: '2026-03-02',
      hireOrderNumber: '2к',
      hireOrderDate: '2026-02-27',
      positions: [
        {
          position: 'інженер',
          department: 'Відділ А',
          since: '2026-03-02',
          orderNumber: '2к',
          orderDate: '2026-02-27',
        },
        { position: 'директор', department: '', since: '2026-09-01', orderNumber: '9к', orderDate: '2026-08-28' },
      ],
    });
    day('2026-12-07');
    const then = (await rowOf('2026-07-01', e.id))!;
    expect(then.cells[POSITION]).toBe('Інженер, з 02.03.2026 р., наказ № 2к від 27.02.2026 р.');
    expect(then.status.position).toBe('інженер');
    expect(then.status.positionSince).toBe('2026-03-02');
    const now = (await rowOf('2026-12-07', e.id))!;
    expect(now.cells[POSITION]).toBe('Директор, з 01.09.2026 р., наказ № 9к від 28.08.2026 р.');
  });

  it('картку внесено пізніше (версія збережена після дати): майбутнього все одно немає', async () => {
    const e = deputy();
    // the first saves of the card happen in November: the baseline and the next version are both later than July
    day('2026-11-10');
    await employees.update(e.id, { registeredAddress: 'м. Тестове, вул. Нова, 9' } as unknown as UpdateEmployeeDto, HR);
    day('2026-12-07');
    const row = (await rowOf('2026-07-01', e.id))!;
    expect(row.cells[POSITION]).toBe(HIRED);
    expect(row.cells[NOTICES]).toBe(HIRE_NOTICE);
    // the data without a date of their own come from the earliest saved version
    expect(row.cells.join(' | ')).toContain('вул. Уявна, 1');
    expect((await rowOf('2026-09-01', e.id))!.cells[POSITION]).toBe(`${HIRED} / ${DISMISSED}`);
  });

  it('черга повідомлень на минулу дату — без змін, що настали пізніше', async () => {
    const e = deputy();
    w.db
      .getRepository(EmployeeChange)
      .seed(
        { employeeId: e.id, type: 'LAST_NAME', effectiveDate: '2026-07-01', skipped: false } as never,
        { employeeId: e.id, type: 'ADDRESS', effectiveDate: '2026-08-15', skipped: false } as never,
      );
    day('2026-08-20');
    expect((await rowOf('2026-07-10', e.id))!.status.pendingNotices).toBe(1);
    expect((await rowOf('2026-08-20', e.id))!.status.pendingNotices).toBe(2);
  });

  it('оперативна відомість на минулу дату рахує за даними на дату', async () => {
    const e = deputy();
    day('2026-12-07');
    const total = async (date: string) => (await reports.operational(date)).rows[0];
    expect((await total('2026-06-30')).total).toBe(0);
    expect(await total('2026-07-01')).toMatchObject({ total: 1, hiredSince2020: 1, dismissedSince2020: 0 });
    expect(await total('2026-09-01')).toMatchObject({ total: 0, hiredSince2020: 1, dismissedSince2020: 1 });
    expect(e.dismissalDate).toBe('2026-08-31');
  });
});
