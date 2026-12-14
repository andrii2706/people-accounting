import { describe, expect, it } from 'vitest';
import { InboxService } from './inbox.service.js';

process.env.JWT_SECRET ??= 'test-secret-test-secret-test-secret-123';
process.env.DATABASE_URL ??= 'postgres://test@localhost/test';

const TODAY = '2026-11-03';

/** Employee with a deferral ending in 10 days and no TCK chosen. */
const employee = {
  id: 'e1',
  lastName: 'Приклад',
  firstName: 'Петро',
  middleName: 'Іванович',
  gender: 'M',
  birthDate: '1990-01-01',
  rankCode: 2,
  navy: false,
  hireDate: '2020-01-01',
  dismissalDate: null,
  militaryRegistered: true,
  reserveTeamNumber: '',
  mobilizationOrderDate: null,
  reserved: false,
  reservationBasis: '',
  reservationUntil: null,
  reservedBy: 'COMPANY',
  specialAccountingCertificate: '',
  deferralUntil: '2026-11-13',
  nextVlkDate: null,
  mobilizedAt: null,
  demobilizedAt: null,
  registryNumber: '123',
  tckId: null,
  trainingProfile: '',
  militaryDocuments: [{ type: 'військовий квиток', number: '000001', series: 'АА' }],
};

function setup(
  readKeys: string[] = [],
  entities: unknown[] = [],
  staff: unknown[] = [employee],
  fetchRequests: unknown[] = [],
) {
  const repo = (rows: unknown[]) => ({ find: () => Promise.resolve(rows) });
  const pending = [
    { id: 'c1', type: 'ADDRESS', effectiveDate: '2026-09-10', employee, letterId: null, skipped: false },
  ];
  const reads = {
    find: () => Promise.resolve(readKeys.map((key) => ({ key }))),
  };
  const org = { get: () => Promise.resolve({ alertDays: 30, notifyDeadlineDays: 7 }) };
  return new InboxService(
    repo(staff) as never,
    repo(pending) as never,
    reads as never,
    repo(entities) as never,
    org as never,
    repo(fetchRequests) as never,
  );
}

/** The main administrator: notifications about every legal entity (fictional account). */
const ADMIN = {
  id: 'u1',
  email: 'admin@example.com',
  fullName: 'Адміністратор',
  role: 'ADMIN',
  legalEntityId: null,
  mustChangePassword: false,
} as const;

describe('InboxService — сповіщення по працівниках', () => {
  it('строки, повідомлення ТЦК і дані картки; спершу непрочитані й небезпечні', async () => {
    const view = await setup().list(ADMIN, TODAY);
    const kinds = view.items.map((i) => `${i.kind}:${i.level}`);
    expect(kinds).toContain('DEADLINE:warning');
    expect(kinds).toContain('TCK:danger'); // зміна адреси від 10.09 — строк до 05.10 минув
    expect(kinds).toContain('CARD:warning'); // не обрано ТЦК
    expect(view.items[0].level).toBe('danger');
    expect(view.unread).toBe(view.items.length);
  });

  it('ключ стабільний: та сама відстрочка — той самий ключ, прочитане не повертається', async () => {
    const first = await setup().list(ADMIN, TODAY);
    const deferral = first.items.find((i) => i.kind === 'DEADLINE')!;
    expect(deferral.key).toBe('DEFERRAL_EXPIRING:e1:2026-11-13');
    // наступного дня текст «через N днів» змінюється, а ключ — ні
    const next = await setup([deferral.key]).list(ADMIN, '2026-11-04');
    expect(next.items.find((i) => i.kind === 'DEADLINE')).toMatchObject({ key: deferral.key, read: true });
    expect(next.unread).toBe(next.items.length - 1);
  });

  it('обліковий запис без юрособи не отримує сповіщень', async () => {
    const view = await setup().list({ ...ADMIN, role: 'DIRECTOR' }, TODAY);
    expect(view).toMatchObject({ items: [], unread: 0 });
  });
});

describe('InboxService — the reservation quota', () => {
  const entity = {
    id: 'le1',
    fullName: 'ТОВ «Вигадана компанія»',
    shortName: 'Вигадана компанія',
    reservationQuotaPercent: 50,
    reservationQuotaValidUntil: '2026-11-10',
  };
  const reserved = {
    ...employee,
    id: 'e2',
    legalEntityId: 'le1',
    reserved: true,
    reservationUntil: '2026-12-31',
    deferralUntil: null,
  };

  it('exceeded and the decision ending — on top, linking to the quota page', async () => {
    const view = await setup([], [entity], [reserved]).list(ADMIN, TODAY);
    const quota = view.items.filter((i) => i.kind === 'QUOTA');
    expect(quota.map((i) => [i.key, i.level, i.link, i.legalEntityId])).toEqual([
      ['QUOTA:le1:over:1', 'danger', 'QUOTA', 'le1'],
      ['QUOTA:le1:ends:2026-11-10', 'warning', 'QUOTA', 'le1'],
    ]);
    expect(quota[0].message).toContain('перевищено на 1');
    expect(quota[0].message).not.toContain('Приклад');
  });

  it('nothing while the quota holds', async () => {
    const view = await setup(
      [],
      [{ ...entity, reservationQuotaValidUntil: null }],
      [{ ...reserved, reserved: false }],
    ).list(ADMIN, TODAY);
    expect(view.items.some((i) => i.kind === 'QUOTA')).toBe(false);
  });
});

describe('InboxService: запити на повторне отримання з 1С', () => {
  const entity = { id: 'le1', shortName: 'ТОВ «Вигадана»', fullName: '', reservationQuotaPercent: null };
  const request = { id: 'r1', legalEntityId: 'le1', status: 'PENDING', requestedById: 'u-hr', expiresAt: null };
  const as = (role: string, id = 'u-x') => ({ ...ADMIN, id, role, legalEntityId: role === 'ADMIN' ? null : 'le1' });

  it('директор і головний адміністратор бачать завдання — без причини й без імен', async () => {
    for (const role of ['DIRECTOR', 'ADMIN']) {
      const view = await setup([], [entity], [], [request]).list(as(role) as never, TODAY);
      const item = view.items.find((i) => i.kind === 'APPROVAL');
      expect(item).toMatchObject({ key: 'HR_FETCH:le1:r1', link: 'HR_SYNC', legalEntityId: 'le1' });
      expect(item?.employeeName).toBe('ТОВ «Вигадана»');
      expect(item?.message).toContain('повторне отримання даних з 1С');
    }
  });

  it('відповідальний за облік не бачить; адміністратор не бачить власного запиту', async () => {
    const hr = await setup([], [entity], [], [request]).list(as('HR') as never, TODAY);
    expect(hr.items.some((i) => i.kind === 'APPROVAL')).toBe(false);
    const own = await setup([], [entity], [], [{ ...request, requestedById: 'u-a' }]).list(
      as('ADMIN', 'u-a') as never,
      TODAY,
    );
    expect(own.items.some((i) => i.kind === 'APPROVAL')).toBe(false);
  });
});

describe('InboxService: повідомлення ТЦК про відчуження транспорту (п. 15, 7 днів)', () => {
  const ENTITY = { id: 'le1', shortName: 'ТОВ «Вигадана компанія»', fullName: 'Вигадана компанія' };
  const SOLD = {
    id: 'v1',
    legalEntityId: 'le1',
    type: 'Вантажний автомобіль',
    brand: 'Уявна-100',
    plateNumber: 'ВС0001АА',
    disposedAt: '2026-10-30',
  };
  const build = (vehicles: unknown[], letters: unknown[]) => {
    const repo = (rows: unknown[]) => ({ find: () => Promise.resolve(rows) });
    return new InboxService(
      repo([]) as never,
      repo([]) as never,
      repo([]) as never,
      repo([ENTITY]) as never,
      { get: () => Promise.resolve({ alertDays: 30, notifyDeadlineDays: 7 }) } as never,
      repo([]) as never,
      repo(vehicles) as never,
      repo(letters) as never,
    );
  };

  it('у строк — попередження, після сьомого дня — прострочено; без ПІБ, з посиланням на транспорт', async () => {
    const [due] = (await build([SOLD], []).list(ADMIN, '2026-11-03')).items;
    expect(due).toMatchObject({
      kind: 'DUTY',
      level: 'warning',
      link: 'VTO',
      legalEntityId: 'le1',
      employeeId: '',
      employeeName: 'ТОВ «Вигадана компанія»',
      key: 'VTO_DISPOSAL:v1:2026-10-30:due',
    });
    expect(due.message).toContain('Уявна-100 ВС0001АА');
    expect(due.message).toContain('до 06.11.2026');
    const [late] = (await build([SOLD], []).list(ADMIN, '2026-11-07')).items;
    expect(late).toMatchObject({ level: 'danger', key: 'VTO_DISPOSAL:v1:2026-10-30:overdue' });
    expect(late.message).toContain('Прострочено');
  });

  it('надіслане повідомлення про цей транспорт — нагадування немає', async () => {
    const sent = {
      id: 'l1',
      number: 'ВО-1',
      date: '2026-11-02',
      status: 'SENT',
      params: { vtoDisposalRefs: [{ vehicleId: 'v1', disposedAt: '2026-10-30' }] },
    };
    expect((await build([SOLD], [sent]).list(ADMIN, '2026-11-03')).items).toEqual([]);
  });
});
