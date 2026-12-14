import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../../test/fake-db.js';
import { ADMIN, HR, ORG, person } from '../../../test/fixtures.js';
import { AuditService } from '../../audit/audit.service.js';
import { blindIndex } from '../../common/crypto/field-encryption.js';
import { Tck } from '../../dictionaries/tck.entity.js';
import type { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import type { OrganizationService } from '../../organization/organization.service.js';
import type { CreateEmployeeDto, UpdateEmployeeDto } from '../employees.dto.js';
import { EmployeesService } from '../employees.service.js';
import { AuditLog } from '../entities/audit-log.entity.js';
import { EmployeeChange } from '../entities/employee-change.entity.js';
import { EmployeeVersion } from '../entities/employee-version.entity.js';
import { Employee } from '../entities/employee.entity.js';
import { EmployeeVersionStore } from './employee-version-store.service.js';
import { EmployeeVersionsService } from './employee-versions.service.js';

let db: FakeDb;
let employees: EmployeesService;
let store: EmployeeVersionStore;
let service: EmployeeVersionsService;

const versions = () => db.getRepository<EmployeeVersion>(EmployeeVersion);
const audit = () => db.getRepository<AuditLog>(AuditLog);
const changes = () => db.getRepository<EmployeeChange>(EmployeeChange);
const day = (iso: string) => vi.setSystemTime(new Date(`${iso}T10:00:00Z`));
const create = (over: Record<string, unknown> = {}) =>
  employees.create(person({ passportType: 'ID_CARD', ...over }) as unknown as CreateEmployeeDto, HR);
const update = (id: string, dto: Record<string, unknown>, user = HR) =>
  employees.update(id, dto as unknown as UpdateEmployeeDto, user);
const numbers = (id: string) =>
  versions()
    .rows.filter((v) => v.employeeId === id)
    .map((v) => `${v.number}:${v.source}`)
    .sort((a, b) => a.localeCompare(b));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  day('2026-10-01');
  db = new FakeDb();
  db.getRepository(LegalEntity).seed({ id: 'le1', fullName: 'ТОВ «Вигадана компанія»', shortName: '' } as never);
  db.getRepository(Tck).seed({ id: 't1', name: 'Шевченківський РТЦК та СП', nameGenitive: '', email: '' } as never);
  const org = { get: async () => ORG } as unknown as OrganizationService;
  const entities = {
    resolveForEmployee: async (id?: string | null) => id || 'le1',
    get: async (id: string) => ({ id }),
  } as unknown as LegalEntitiesService;
  const auditService = new AuditService(audit() as never);
  store = new EmployeeVersionStore(db.dataSource as never);
  employees = new EmployeesService(
    db.getRepository(Employee) as never,
    changes() as never,
    audit() as never,
    db.dataSource as never,
    org,
    auditService,
    entities,
    undefined,
    undefined,
    store,
  );
  service = new EmployeeVersionsService(employees, store, auditService, db.dataSource as never);
});

afterEach(() => vi.useRealTimers());

describe('версія на кожне збереження', () => {
  it('створення, зміна і звільнення — по версії; збереження без змін версії не додає', async () => {
    const e = await create();
    expect(numbers(e.id)).toEqual(['1:CREATE']);
    day('2026-10-10');
    await update(e.id, { phone: '+380501112233', changeMeta: { basis: 'заява від 10.10.2026' } });
    await update(e.id, { phone: '+380501112233' });
    expect(numbers(e.id)).toEqual(['1:CREATE', '2:UPDATE']);
    const second = versions().rows.find((v) => v.number === 2)!;
    expect(second).toMatchObject({
      effectiveDate: '2026-10-10',
      basis: 'заява від 10.10.2026',
      changedFields: ['phone'],
      createdById: 'u-hr',
      createdByName: 'Кадровик Вигаданий',
    });
    expect(second.data.phone).toBe('+380501112233');
    expect(second.data.lastName).toBe('Вигаданий');
    // the entry of «Історія змін» written by the same save
    expect(audit().rows.find((r) => r.id === second.auditLogId)?.action).toBe('UPDATE');

    day('2026-10-20');
    await employees.dismiss(e.id, { dismissalDate: '2026-10-19', dismissalOrderNumber: '7' } as never, HR);
    expect(numbers(e.id)).toEqual(['1:CREATE', '2:UPDATE', '3:DISMISS']);
    expect(versions().rows.find((v) => v.number === 3)).toMatchObject({ effectiveDate: '2026-10-19' });
  });

  it('імпорт позначено як імпорт; дата дії не пізніша за день збереження', async () => {
    const { ids } = await employees.createMany(
      [person({ passportType: 'ID_CARD' }) as unknown as CreateEmployeeDto],
      HR,
      {
        hireNotices: 'NONE',
        source: '1С',
      } as never,
    );
    expect(numbers(ids[0])).toEqual(['1:IMPORT']);
    await update(ids[0], { phone: '+380501112233', changeMeta: { effectiveDate: '2026-12-31' } });
    expect(versions().rows.find((v) => v.number === 2)?.effectiveDate).toBe('2026-10-01');
  });

  it('картка, збережена до появи версій: перед першою зміною зберігається початкова версія', async () => {
    const [old] = db
      .getRepository<Employee>(Employee)
      .seed({ ...person({ passportType: 'ID_CARD' }), id: 'old-1' } as never);
    old.updatedAt = new Date('2026-09-15T08:00:00Z');
    await update(old.id, { phone: '+380501112233' });
    expect(numbers('old-1')).toEqual(['1:BASELINE', '2:UPDATE']);
    const baseline = versions().rows.find((v) => v.number === 1)!;
    expect(baseline).toMatchObject({ effectiveDate: '2026-09-15', createdById: null });
    expect(baseline.data.phone).toBe('');
  });

  it('початкова версія з’являється й під час першого перегляду — рівно одна', async () => {
    db.getRepository<Employee>(Employee).seed({ ...person({ passportType: 'ID_CARD' }), id: 'old-2' } as never);
    const first = await service.list('old-2');
    const again = await service.list('old-2');
    expect(first).toHaveLength(1);
    expect(again).toHaveLength(1);
    expect(first[0]).toMatchObject({ number: 1, source: 'BASELINE', sourceLabel: 'Початкова версія', current: true });
  });

  it('«Історія змін» знає версію кожного запису', async () => {
    const e = await create();
    await update(e.id, { phone: '+380501112233' });
    const trail = await employees.auditTrail(e.id);
    expect(trail.map((t) => [t.action, t.versionNumber])).toEqual(
      expect.arrayContaining([
        ['CREATE', 1],
        ['UPDATE', 2],
      ]),
    );
    expect(trail.every((t) => !!t.versionId)).toBe(true);
  });
});

describe('дані станом на дату', () => {
  it('картка такою, якою була на дату, і чим вона відрізняється від теперішньої', async () => {
    const e = await create();
    day('2026-11-01');
    await update(e.id, { registeredAddress: 'м. Тестове, вул. Нова, 9', phone: '+380501112233' });
    day('2026-12-01');

    const then = await service.asOf(e.id, '2026-10-15', HR);
    expect(then).toMatchObject({
      asOf: '2026-10-15',
      exact: true,
      differences: 2,
      fullName: 'Вигаданий Петро Іванович',
    });
    expect(then.version).toMatchObject({ number: 1, current: false });
    const address = then.sections.flatMap((s) => s.rows).find((r) => r.field === 'registeredAddress');
    expect(address).toMatchObject({
      value: 'м. Тестове, вул. Уявна, 1',
      current: 'м. Тестове, вул. Нова, 9',
      changed: true,
      restorable: true,
    });

    const now = await service.asOf(e.id, '2026-12-01', HR);
    expect(now.version).toMatchObject({ number: 2, current: true });
    expect(now.differences).toBe(0);
  });

  it('раніше за першу версію — найдавніша, з позначкою; майбутня дата — відмова', async () => {
    const e = await create();
    const early = await service.asOf(e.id, '2026-01-01', HR);
    expect(early).toMatchObject({ exact: false });
    expect(early.version.number).toBe(1);
    await expect(service.asOf(e.id, '2027-01-01', HR)).rejects.toThrow('Дата ще не настала');
  });

  it('перегляд версії — у журналі лише ідентифікатори', async () => {
    const e = await create();
    await service.asOf(e.id, '2026-10-01', HR);
    const view = audit().rows.find((r) => r.action === 'VIEW')!;
    expect(view).toMatchObject({ entity: 'employee', entityId: e.id, userId: 'u-hr', diff: { version: [null, 1] } });
  });

  it('версія з «Історії змін»: що вона змінила — «було → стало»', async () => {
    const e = await create();
    await update(e.id, { lastName: 'Тестовий' });
    const [latest] = await service.list(e.id);
    const view = await service.get(e.id, latest.id, HR);
    expect(view.previousNumber).toBe(1);
    expect(view.changes).toEqual([{ field: 'lastName', label: 'Прізвище', from: 'Вигаданий', to: 'Тестовий' }]);
    expect(latest.changedFields).toEqual(['Прізвище']);
    await expect(service.get(e.id, 'no-such-version', HR)).rejects.toThrow('Збережену версію картки не знайдено');
  });
});

describe('повернути попередні дані', () => {
  async function changed() {
    const e = await create({ tckId: 't1' });
    day('2026-11-01');
    await update(e.id, {
      registeredAddress: 'м. Тестове, вул. Нова, 9',
      phone: '+380501112233',
      lastName: 'Тестовий',
      changeMeta: { notify: false },
    });
    day('2026-12-01');
    const first = (await service.list(e.id)).find((v) => v.number === 1)!;
    return { e, first };
  }

  it('уся картка: нова версія (нічого не видалено), запис у журналі, зміни — у черзі повідомлень ТЦК', async () => {
    const { e, first } = await changed();
    const restored = await service.restore(
      e.id,
      first.id,
      {
        reason: ' Помилково змінили дані ',
        changeMeta: { effectiveDate: '2026-11-20', basis: 'службова записка № 3' },
      },
      HR,
    );
    expect(restored).toMatchObject({
      registeredAddress: 'м. Тестове, вул. Уявна, 1',
      phone: '',
      lastName: 'Вигаданий',
    });
    expect(numbers(e.id)).toEqual(['1:CREATE', '2:UPDATE', '3:RESTORE']);
    const third = versions().rows.find((v) => v.number === 3)!;
    expect(third).toMatchObject({
      reason: 'Помилково змінили дані',
      restoredFromId: first.id,
      effectiveDate: '2026-11-20',
      basis: 'службова записка № 3',
    });
    expect([...third.changedFields].sort((a, b) => a.localeCompare(b))).toEqual([
      'lastName',
      'phone',
      'registeredAddress',
    ]);

    const entry = audit().rows.find((r) => r.action === 'RESTORE')!;
    expect(entry.diff).toMatchObject({
      restoredFrom: [null, 'версія № 1'],
      restoreReason: [null, 'Помилково змінили дані'],
      lastName: ['Тестовий', 'Вигаданий'],
    });
    // the same consequences as an edit: the surname and the address go to the TCK, with the chosen date and grounds
    const queue = changes().rows.filter((c) => !c.skipped && ['LAST_NAME', 'REGISTERED_ADDRESS'].includes(c.type));
    expect(queue.map((c) => c.type).sort((a, b) => a.localeCompare(b))).toEqual(['LAST_NAME', 'REGISTERED_ADDRESS']);
    expect(queue.every((c) => c.effectiveDate === '2026-11-20' && c.basis === 'службова записка № 3')).toBe(true);

    const list = await service.list(e.id);
    expect(list[0]).toMatchObject({ number: 3, source: 'RESTORE', restoredFromNumber: 1, current: true });
    // the first version now reads the same as the card
    expect(list.find((v) => v.number === 1)?.current).toBe(true);
  });

  it('лише обрані поля: решта лишається як є', async () => {
    const { e, first } = await changed();
    const restored = await service.restore(
      e.id,
      first.id,
      { fields: ['registeredAddress'], reason: 'Повернули адресу' },
      HR,
    );
    expect(restored).toMatchObject({
      registeredAddress: 'м. Тестове, вул. Уявна, 1',
      phone: '+380501112233',
      lastName: 'Тестовий',
    });
    expect(versions().rows.find((v) => v.number === 3)?.changedFields).toEqual(['registeredAddress']);
  });

  it('список повертається цілим (військові документи)', async () => {
    const e = await create({
      militaryDocuments: [{ type: 'Військовий квиток', series: 'АА', number: '123456', issuedBy: 'Уявний РТЦК' }],
    });
    await update(e.id, { militaryDocuments: [{ type: 'Тимчасове посвідчення', series: 'ББ', number: '654321' }] });
    const first = (await service.list(e.id)).find((v) => v.number === 1)!;
    const view = await service.get(e.id, first.id, HR);
    expect(view.sections.flatMap((s) => s.rows).find((r) => r.field === 'militaryDocuments')).toMatchObject({
      changed: true,
      restorable: true,
    });
    const restored = await service.restore(e.id, first.id, { fields: ['militaryDocuments'], reason: 'Помилка' }, HR);
    expect(restored.militaryDocuments).toHaveLength(1);
    expect(restored.militaryDocuments[0]).toMatchObject({ type: 'Військовий квиток', series: 'АА', number: '123456' });
  });

  it('нічого не відрізняється або поле не з переліку — відмова', async () => {
    const { e, first } = await changed();
    const [latest] = await service.list(e.id);
    await expect(service.restore(e.id, latest.id, { reason: 'Перевірка' }, HR)).rejects.toThrow('повертати нічого');
    await expect(service.restore(e.id, first.id, { fields: ['email'], reason: 'Перевірка' }, HR)).rejects.toThrow(
      'не відрізняються від поточних даних або їх не можна повернути: Email',
    );
    await expect(
      service.restore(e.id, first.id, { fields: ['legalEntityId'], reason: 'Перевірка' }, HR),
    ).rejects.toThrow('не можна повернути');
    await expect(service.restore(e.id, 'no-such-version', { reason: 'Перевірка' }, HR)).rejects.toThrow(
      'Збережену версію картки не знайдено',
    );
    expect(numbers(e.id)).toEqual(['1:CREATE', '2:UPDATE']);
  });

  it('та сама перевірка, що й під час збереження: часткове повернення, яке ламає правила, не проходить', async () => {
    const e = await create({
      passportType: 'BOOK',
      passportSeries: 'КС',
      passportNumber: '123456',
      passportIssuedBy: 'Уявним РВ',
    });
    await update(e.id, {
      passportType: 'ID_CARD',
      passportSeries: '',
      passportNumber: '000000001',
      passportIssuedBy: '4610',
    });
    const first = (await service.list(e.id)).find((v) => v.number === 1)!;
    // the series of a booklet without the type of the passport — an ID card has no series
    const error = await service.restore(e.id, first.id, { fields: ['passportSeries'], reason: 'Помилка' }, HR).then(
      () => null,
      (err: { getResponse(): { errors: { field: string; message: string }[] } }) => err.getResponse(),
    );
    expect(error?.errors).toEqual([
      expect.objectContaining({ field: 'passportSeries', message: 'У ID-картки серії немає' }),
    ]);
    expect(numbers(e.id)).toEqual(['1:CREATE', '2:UPDATE']);
    // the whole passport together is consistent — restored
    const restored = await service.restore(
      e.id,
      first.id,
      { fields: ['passportType', 'passportSeries', 'passportNumber', 'passportIssuedBy'], reason: 'Помилка' },
      HR,
    );
    expect(restored).toMatchObject({ passportType: 'BOOK', passportSeries: 'КС', passportNumber: '123456' });
  });

  it('правила картки діють і тут: бронювання без строку не повертається', async () => {
    const e = await create({ reserved: true, reservationUntil: '2027-06-01' });
    await update(e.id, { reserved: false });
    const first = (await service.list(e.id)).find((v) => v.number === 1)!;
    await expect(service.restore(e.id, first.id, { fields: ['reserved'], reason: 'Помилка' }, HR)).rejects.toThrow();
    const restored = await service.restore(
      e.id,
      first.id,
      { fields: ['reserved', 'reservationUntil'], reason: 'Помилка' },
      HR,
    );
    expect(restored).toMatchObject({ reserved: true, reservationUntil: '2027-06-01' });
  });

  it('РНОКПП і табельний номер не дублюються: якщо їх уже має інший працівник — відмова', async () => {
    const e = await create({ rnokpp: '3200000001', personnelNumber: '101' });
    await update(e.id, { rnokpp: '3200000002', personnelNumber: '102' }, ADMIN);
    db.getRepository<Employee>(Employee).seed({
      ...person({ passportType: 'ID_CARD', personnelNumber: '101', rnokpp: '3200000001' }),
      id: 'other-1',
      rnokppHash: blindIndex('3200000001'),
    } as never);
    const first = (await service.list(e.id)).find((v) => v.number === 1)!;
    await expect(service.restore(e.id, first.id, { fields: ['rnokpp'], reason: 'Помилка' }, ADMIN)).rejects.toThrow(
      'Не можна повернути РНОКПП: зараз він записаний у картці іншого працівника',
    );
    await expect(
      service.restore(e.id, first.id, { fields: ['personnelNumber'], reason: 'Помилка' }, ADMIN),
    ).rejects.toThrow('Не можна повернути табельний номер 101');
    expect(numbers(e.id)).toEqual(['1:CREATE', '2:UPDATE']);
  });

  it('РНОКПП повертає лише адміністратор — як і змінює', async () => {
    const e = await create({ rnokpp: '3200000001' });
    await update(e.id, { rnokpp: '3200000002' }, ADMIN);
    const first = (await service.list(e.id)).find((v) => v.number === 1)!;
    await expect(service.restore(e.id, first.id, { fields: ['rnokpp'], reason: 'Помилка' }, HR)).rejects.toThrow();
    const restored = await service.restore(e.id, first.id, { fields: ['rnokpp'], reason: 'Помилка' }, ADMIN);
    expect(restored.rnokpp).toBe('3200000001');
  });

  it('ТЦК, якого вже немає в довіднику, не повертається', async () => {
    const { e, first } = await changed();
    await update(e.id, { tckId: null });
    db.getRepository(Tck).rows.length = 0;
    await expect(service.restore(e.id, first.id, { fields: ['tckId'], reason: 'Помилка' }, HR)).rejects.toThrow(
      'ТЦК «Шевченківський РТЦК та СП» більше немає в довіднику',
    );
  });
});

describe('списки на минулу дату', () => {
  it('дані багатьох карток станом на дату: остання версія на той день; без версій — картки немає в результаті', async () => {
    const a = await create({ lastName: 'Перший' });
    const b = await create({ lastName: 'Другий' });
    day('2026-11-01');
    await update(a.id, { lastName: 'Змінений' });
    day('2026-12-01');
    const then = await store.snapshotsAsOf([a.id, b.id, 'no-versions'], '2026-10-15');
    expect(then.get(a.id)?.lastName).toBe('Перший');
    expect(then.get(b.id)?.lastName).toBe('Другий');
    expect(then.has('no-versions')).toBe(false);
    expect((await store.snapshotsAsOf([a.id], '2026-11-15')).get(a.id)?.lastName).toBe('Змінений');
    expect((await store.snapshotsAsOf([], '2026-11-15')).size).toBe(0);
  });
});
