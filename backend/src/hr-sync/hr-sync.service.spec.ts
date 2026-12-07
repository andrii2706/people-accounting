import type { HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, HR } from '../../test/fixtures.js';
import { wire } from '../../test/wiring.js';
import { AuditService } from '../audit/audit.service.js';
import { Tck } from '../dictionaries/tck.entity.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { EmployeeChange } from '../employees/entities/employee-change.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { SecurityService } from '../security/security.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { SubscriptionGateService } from '../subscriptions/subscription-gate.service.js';
import { User } from '../users/user.entity.js';
import { HrSyncBatch } from './entities/hr-sync-batch.entity.js';
import { HrSyncFetchRequest } from './entities/hr-sync-fetch-request.entity.js';
import { HrSyncSettings } from './entities/hr-sync-settings.entity.js';
import { HrFetchRequestsService } from './hr-fetch-requests.service.js';
import { HrSyncService } from './hr-sync.service.js';
import { ODataError, OneCODataClient } from './odata/one-c-odata.client.js';

let w: ReturnType<typeof wire>;
let gate: { gate: ReturnType<typeof vi.fn> };
let record: ReturnType<typeof vi.fn>;
let service: HrSyncService;
let requests: HrFetchRequestsService;
let sendTo: ReturnType<typeof vi.fn>;
const fetchRequests = () => w.db.getRepository<HrSyncFetchRequest>(HrSyncFetchRequest);
const journal = () => w.db.getRepository<AuditLog>(AuditLog).rows;

/** Fictional accounts of the legal entity «le1». */
const DIRECTOR = {
  ...HR,
  id: 'u-dir',
  email: 'director@example.com',
  fullName: 'Директор Вигаданий',
  role: 'DIRECTOR',
} as typeof HR;
const WEEK_MS = 7 * 24 * 3600_000;
const settings = () => w.db.getRepository<HrSyncSettings>(HrSyncSettings);
const batches = () => w.db.getRepository<HrSyncBatch>(HrSyncBatch);
const employees = () => w.db.getRepository<Employee>(Employee);

const DTO = {
  system: 'ZUP',
  mode: 'PUSH',
  autoApply: true,
  militaryPolicy: 'FILL_EMPTY',
  importDismissed: false,
} as const;

/** Fictional people as 1C sends them. */
const PEOPLE = [
  {
    lastName: 'Вигаданий',
    firstName: 'Петро',
    middleName: 'Іванович',
    gender: 'M',
    birthDate: '1990-01-01',
    position: 'Інженер',
    hireDate: '2020-01-01',
    personnelNumber: '007',
  },
  {
    lastName: 'Тестова',
    firstName: 'Олена',
    middleName: 'Петрівна',
    gender: 'F',
    birthDate: '1992-02-02',
    position: 'Бухгалтер',
    hireDate: '2021-03-01',
    personnelNumber: '008',
  },
];

beforeEach(() => {
  w = wire();
  gate = { gate: vi.fn(async () => 'OK') };
  record = vi.fn();
  sendTo = vi.fn(async () => true);
  const audit = new AuditService(w.db.getRepository(AuditLog) as never);
  w.db.getRepository(User).seed(
    {
      id: 'u-dir',
      email: 'director@example.com',
      role: 'DIRECTOR',
      legalEntityId: 'le1',
      isActive: true,
      notify: true,
    } as never,
    { id: 'u-hr', email: 'hr@example.com', role: 'HR', legalEntityId: 'le1', isActive: true, notify: true } as never,
    {
      id: 'u-dir2',
      email: 'other@example.com',
      role: 'DIRECTOR',
      legalEntityId: 'le2',
      isActive: true,
      notify: true,
    } as never,
  );
  requests = new HrFetchRequestsService(
    fetchRequests() as never,
    settings() as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(User) as never,
    { sendTo } as unknown as NotificationsService,
    audit,
  );
  service = new HrSyncService(
    settings() as never,
    batches() as never,
    employees() as never,
    w.db.getRepository(Tck) as never,
    w.db.getRepository(LegalEntity) as never,
    w.employees,
    gate as unknown as SubscriptionGateService,
    { record } as unknown as SecurityService,
    requests,
    audit,
  );
});
afterEach(() => vi.restoreAllMocks());

async function pushKey(over: Record<string, unknown> = {}) {
  await service.save('le1', { ...DTO, ...over } as never, ADMIN);
  const { token } = await service.issueToken('le1', ADMIN);
  return `Bearer ${token}`;
}

describe('HrSyncService: налаштування', () => {
  it('без налаштувань — типовий вигляд; збереження й ключ (показано один раз, у вигляді — лише префікс)', async () => {
    expect((await service.view('le1')).configured).toBe(false);
    const view = await service.save('le1', { ...DTO, pushAllowedIps: '10.0.0.1, 10.0.0.2' } as never, ADMIN);
    expect(view).toMatchObject({ configured: true, mode: 'PUSH', pushAllowedIps: '10.0.0.1, 10.0.0.2' });
    const { token, settings: s } = await service.issueToken('le1', ADMIN, 30);
    expect(token.startsWith(s.tokenPrefix)).toBe(true);
    expect(JSON.stringify(s)).not.toContain(token);
    expect(s.tokenExpiresAt).toBeTruthy();
    expect((await service.revokeToken('le1')).tokenPrefix).toBe('');
    expect(service.label(view)).toContain('надсилання з 1С');
  });

  it('OData: лише для 1С, потрібні адреса, користувач і пароль, лише https', async () => {
    await expect(service.save('le1', { ...DTO, mode: 'ODATA', system: 'OTHER' } as never, ADMIN)).rejects.toThrow(
      'лише для баз 1С',
    );
    await expect(service.save('le1', { ...DTO, mode: 'ODATA' } as never, ADMIN)).rejects.toThrow('вкажіть адресу');
    // production rules: no plain http (development allows a 1C server in the local network)
    const env = (service as unknown as { env: object }).env;
    (service as unknown as { env: object }).env = { ...env, allowPrivateDbHosts: false };
    await expect(
      service.save(
        'le1',
        { ...DTO, mode: 'ODATA', odataUrl: 'http://1c.example.com/base', odataUser: 'u', odataPassword: 'p' } as never,
        ADMIN,
      ),
    ).rejects.toThrow('https://');
    const ok = await service.save(
      'le1',
      {
        ...DTO,
        mode: 'ODATA',
        odataUrl: 'https://1c.example.com/base',
        odataUser: 'u',
        odataPassword: 'p',
      } as never,
      ADMIN,
    );
    expect(ok).toMatchObject({ hasOdataPassword: true, fetchState: 'FREE', fetchedAt: null });
    expect(ok).not.toHaveProperty('frequency');
    expect(ok).not.toHaveProperty('scheduleEnabled');
    expect(JSON.stringify(ok)).not.toContain('"p"');
  });

  it('невідома юрособа; вимкнення стирає налаштування й історію', async () => {
    await expect(service.view('nope')).rejects.toThrow('Юрособу не знайдено');
    await pushKey();
    await service.remove('le1');
    expect(settings().rows).toHaveLength(0);
    await expect(service.issueToken('le1', ADMIN)).rejects.toThrow('ще не налаштовано');
  });

  it('вимкнення після отримання: з’єднання стерто, але блокування лишається — і після нового підключення', async () => {
    const auth = await pushKey();
    await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    await service.remove('le1');
    expect(settings().rows[0]).toMatchObject({ disconnected: true, tokenHash: '', odataPassword: '' });
    expect(batches().rows).toHaveLength(0);
    expect(await service.view('le1')).toMatchObject({ configured: false, fetchState: 'LOCKED' });
    await expect(service.issueToken('le1', ADMIN)).rejects.toThrow('ще не налаштовано');
    const again = await service.save('le1', { ...DTO, mode: 'FILE' } as never, ADMIN);
    expect(again).toMatchObject({ configured: true, fetchState: 'LOCKED' });
    expect(again.fetchedAt).toBeTruthy();
  });
});

describe('HrSyncService.receivePush — дані з 1С', () => {
  it('ключ і адреса правильні — нові картки одразу (autoApply), у журналі «інтеграція з 1С»', async () => {
    const auth = await pushKey();
    const res = await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    expect(res).toMatchObject({ received: 2, status: 'APPLIED' });
    expect(
      employees()
        .rows.map((e) => e.lastName)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['Вигаданий', 'Тестова']);
    expect(settings().rows[0].lastStatus).toBe('APPLIED');
    const again = await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    expect(again.counts.create).toBe(0);
  });

  it('без autoApply — чекає на перегляд; застосувати двічі не можна; відхилити', async () => {
    const auth = await pushKey({ autoApply: false });
    const res = await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    expect(res.status).toBe('PENDING');
    expect(employees().rows).toHaveLength(0);
    const applied = await service.apply('le1', res.batchId, ADMIN);
    expect(applied.status).toBe('APPLIED');
    expect(employees().rows).toHaveLength(2);
    await expect(service.apply('le1', res.batchId, ADMIN)).rejects.toThrow('вже оброблено');
    const second = await service.receivePush(auth, '10.0.0.1', {
      employees: [{ ...PEOPLE[0], position: 'Старший інженер' }],
    });
    const discarded = await service.discard('le1', second.batchId, ADMIN);
    expect(discarded.status).toBe('DISCARDED');
    await expect(service.discard('le1', second.batchId, ADMIN)).rejects.toThrow('вже оброблено');
    expect((await service.history('le1')).length).toBe(2);
    expect((await service.batch('le1', res.batchId)).items.length).toBe(2);
    await expect(service.batch('le1', 'nope')).rejects.toThrow('Отримання не знайдено');
  });

  it('зміна посади з 1С — через картку: повідомлення ТЦК у черзі', async () => {
    const auth = await pushKey();
    await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    w.db.getRepository(EmployeeChange).rows.length = 0;
    await service.receivePush(auth, '10.0.0.1', {
      employees: [{ ...PEOPLE[0], position: 'Старший інженер' }, PEOPLE[1]],
    });
    expect(employees().rows.find((e) => e.lastName === 'Вигаданий')?.position).toBe('Старший інженер');
    expect(w.db.getRepository(EmployeeChange).rows.map((c) => c.type)).toContain('POSITION');
  });

  it('хибний ключ, прострочений ключ, чужа адреса, вимкнений прийом, неактивна підписка', async () => {
    await expect(service.receivePush('Bearer nope', '10.0.0.1', { employees: PEOPLE })).rejects.toThrow(
      'Невірний або відкликаний ключ',
    );
    const auth = await pushKey({ pushAllowedIps: '10.0.0.1' });
    await expect(service.ping(auth, '10.9.9.9')).rejects.toThrow('не входить до дозволених');
    expect(record).toHaveBeenCalledWith('HR_PUSH_DENIED', expect.anything(), { reason: 'адреса не дозволена' });
    gate.gate.mockResolvedValueOnce('EXPIRED');
    await expect(service.ping(auth, '10.0.0.1')).rejects.toThrow('Підписка юрособи неактивна');
    expect(await service.ping(auth, '10.0.0.1')).toEqual({
      ok: true,
      legalEntity: 'ТОВ «Вигадана компанія»',
      edrpou: '12345678',
    });
    settings().rows[0].tokenExpiresAt = new Date(Date.now() - 1000);
    await expect(service.ping(auth, '10.0.0.1')).rejects.toThrow('Строк дії ключа минув');
    settings().rows[0].tokenExpiresAt = null;
    settings().rows[0].mode = 'ODATA';
    await expect(service.ping(auth, '10.0.0.1')).rejects.toThrow('прийом даних з 1С вимкнено');
  });

  it('хибне тіло — 400 з поясненням', async () => {
    const auth = await pushKey();
    await expect(service.receivePush(auth, '10.0.0.1', {})).rejects.toThrow();
  });

  it('одне отримання: частини — протягом години; далі ключ не діє й відкликається (403 HR_FETCH_LOCKED)', async () => {
    const auth = await pushKey();
    await service.receivePush(auth, '10.0.0.1', { employees: [PEOPLE[0]] });
    const first = settings().rows[0].fetchedAt;
    expect(first).toBeInstanceOf(Date);
    // the next part of the same delivery
    await service.receivePush(auth, '10.0.0.1', { employees: [PEOPLE[1]] });
    expect(settings().rows[0].fetchedAt).toBe(first);
    expect((await service.view('le1')).fetchState).toBe('LOCKED');
    settings().rows[0].firstPushAt = new Date(Date.now() - 2 * 3600_000);
    const refused = await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE }).catch((e) => e);
    expect(refused.getStatus()).toBe(403);
    expect(refused.getResponse()).toMatchObject({ code: 'HR_FETCH_LOCKED' });
    expect(refused.message).toContain('лише з погодження директора');
    expect(settings().rows[0].tokenHash).toBe('');
  });

  it('хибне тіло не витрачає єдиного отримання', async () => {
    const auth = await pushKey();
    await expect(service.receivePush(auth, '10.0.0.1', {})).rejects.toThrow();
    expect(settings().rows[0].fetchedAt ?? null).toBeNull();
    expect((await service.ping(auth, '10.0.0.1')).ok).toBe(true);
    expect(settings().rows[0].fetchedAt ?? null).toBeNull();
  });

  it('погодження директора дозволяє рівно одне надсилання з 1С (перевірка ключа його не витрачає)', async () => {
    const auth = await pushKey();
    await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    settings().rows[0].firstPushAt = new Date(Date.now() - 2 * 3600_000);
    const request = await requests.create('le1', { reason: 'Оновили штатний розпис' }, HR);
    await requests.decide('le1', request.id, 'APPROVED', {}, DIRECTOR);
    expect((await service.ping(auth, '10.0.0.1')).ok).toBe(true);
    expect(fetchRequests().rows[0].status).toBe('APPROVED');
    await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    expect(fetchRequests().rows[0].status).toBe('USED');
    settings().rows[0].firstPushAt = new Date(Date.now() - 2 * 3600_000);
    await expect(service.receivePush(auth, '10.0.0.1', { employees: PEOPLE })).rejects.toThrow('лише з погодження');
  });
});

describe('HrSyncService: OData', () => {
  async function odata(over: Record<string, unknown> = {}) {
    await service.save(
      'le1',
      {
        ...DTO,
        mode: 'ODATA',
        odataUrl: 'https://1c.example.com/base',
        odataUser: 'u',
        odataPassword: 'p',
        ...over,
      } as never,
      ADMIN,
    );
  }
  const profile = { profile: { title: 'ЗУП 3.1' }, missing: [], fields: {} };

  it('check: з’єднання є — організації й кількість працюючих; помилка 1С — повідомлення', async () => {
    await odata();
    vi.spyOn(OneCODataClient.prototype, 'profile').mockResolvedValue(profile as never);
    vi.spyOn(OneCODataClient.prototype, 'organizations').mockResolvedValue([
      { ref: 'r', code: '12345678', name: 'Вигадана' },
    ]);
    vi.spyOn(OneCODataClient.prototype, 'employees').mockResolvedValue([
      ...PEOPLE,
      { ...PEOPLE[0], dismissalDate: '2026-01-01' },
    ] as never);
    const ok = await service.check('le1');
    expect(ok).toMatchObject({ ok: true, detected: 'ЗУП 3.1', employees: 2 });
    vi.spyOn(OneCODataClient.prototype, 'profile').mockRejectedValue(new ODataError('Невірний пароль 1С'));
    expect(await service.check('le1')).toMatchObject({ ok: false, message: 'Невірний пароль 1С' });
  });

  const mockOData = () => {
    vi.spyOn(OneCODataClient.prototype, 'profile').mockResolvedValue(profile as never);
    return vi.spyOn(OneCODataClient.prototype, 'employees').mockResolvedValue(PEOPLE as never);
  };
  const lockedError = async () => {
    const err = await service.pull('le1', HR).catch((e) => e);
    expect(err.getStatus()).toBe(409);
    expect(err.getResponse()).toMatchObject({ code: 'HR_FETCH_LOCKED' });
    return err as Error;
  };

  it('pull: порожньо чи помилка 1С — FAILED і єдине отримання НЕ витрачено; далі — пакет', async () => {
    await odata();
    const read = mockOData();
    read.mockResolvedValueOnce([]);
    await expect(service.pull('le1', ADMIN)).rejects.toThrow('не знайдено працівників');
    expect(settings().rows[0].lastStatus).toBe('FAILED');
    read.mockRejectedValueOnce(new Error('socket hang up'));
    await expect(service.pull('le1', ADMIN)).rejects.toThrow('Не вдалося прочитати дані з 1С');
    expect((await service.view('le1')).fetchState).toBe('FREE');
    const batch = await service.pull('le1', ADMIN);
    expect(batch).toMatchObject({ status: 'APPLIED', source: 'ODATA_MANUAL' });
    expect((await service.view('le1')).fetchState).toBe('LOCKED');
    expect(journal().some((r) => 'HR_SYNC_FETCH' in r.diff)).toBe(true);
  });

  it('pull без OData — помилка', async () => {
    await pushKey();
    await expect(service.pull('le1', ADMIN)).rejects.toThrow('оберіть спосіб «OData»');
  });

  it('перше отримання вільне, друге — 409 HR_FETCH_LOCKED; зміна налаштувань блокування не знімає', async () => {
    await odata({ autoApply: false });
    mockOData();
    const first = await service.pull('le1', HR);
    expect(first.status).toBe('PENDING');
    // locked from the moment the data are received, not only after «Застосувати»
    expect((await lockedError()).message).toContain('лише з погодження директора');
    await odata({ autoApply: false, odataUrl: 'https://other.example.com/base', organizationCode: '12345678' });
    await lockedError();
    await service.discard('le1', first.id, HR);
    await lockedError();
  });

  it('два одночасні перші отримання — проходить лише одне', async () => {
    await odata();
    mockOData();
    const results = await Promise.allSettled([service.pull('le1', HR), service.pull('le1', HR)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(batches().rows).toHaveLength(1);
  });

  it('запит → погодження директора → рівно одне отримання → знову заблоковано', async () => {
    await odata();
    const read = mockOData();
    await service.pull('le1', HR);
    const request = await requests.create('le1', { reason: '  Прийняли нових працівників  ' }, HR);
    expect(request).toMatchObject({ status: 'PENDING', reason: 'Прийняли нових працівників', canDecide: false });
    expect((await service.view('le1')).fetchState).toBe('REQUESTED');
    await lockedError();

    const approved = await requests.decide('le1', request.id, 'APPROVED', { comment: ' Гаразд ' }, DIRECTOR);
    expect(approved).toMatchObject({ status: 'APPROVED', decidedBy: 'Директор Вигаданий', decisionComment: 'Гаразд' });
    expect(Date.parse(approved.expiresAt!) - Date.parse(approved.decidedAt!)).toBe(WEEK_MS);
    const view = await service.view('le1');
    expect(view).toMatchObject({ fetchState: 'APPROVED', approvalExpiresAt: approved.expiresAt });

    // a failed read of 1C does not spend the approval
    read.mockRejectedValueOnce(new ODataError('Невірний пароль 1С'));
    await expect(service.pull('le1', HR)).rejects.toThrow('Невірний пароль 1С');
    expect(fetchRequests().rows[0].status).toBe('APPROVED');

    await service.pull('le1', HR);
    expect(fetchRequests().rows[0]).toMatchObject({ status: 'USED' });
    expect(fetchRequests().rows[0].usedAt).toBeInstanceOf(Date);
    expect((await service.view('le1')).fetchState).toBe('LOCKED');
    await lockedError();
    expect((await requests.list('le1', HR))[0].status).toBe('USED');
  });

  it('погодження, яким не скористалися за 7 днів, спливає — отримання відмовлено', async () => {
    await odata();
    mockOData();
    await service.pull('le1', HR);
    const request = await requests.create('le1', { reason: 'Звірка даних' }, HR);
    await requests.decide('le1', request.id, 'APPROVED', {}, DIRECTOR);
    fetchRequests().rows[0].expiresAt = new Date(Date.now() - 1000);
    await lockedError();
    expect((await service.view('le1')).fetchState).toBe('LOCKED');
    expect((await requests.list('le1', HR))[0].status).toBe('EXPIRED');
    // an expired approval does not block a new request
    expect((await requests.create('le1', { reason: 'Ще раз' }, HR)).status).toBe('PENDING');
  });

  it('purge: старі отримання видаляються', async () => {
    const auth = await pushKey({ autoApply: false });
    await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    batches().rows[0].receivedAt = new Date('2000-01-01');
    expect(await service.purge()).toBe(1);
  });
});

describe('HrFetchRequestsService — запити на повторне отримання', () => {
  async function locked() {
    const auth = await pushKey();
    await service.receivePush(auth, '10.0.0.1', { employees: PEOPLE });
    settings().rows[0].firstPushAt = new Date(Date.now() - 2 * 3600_000);
  }
  const coded = async (p: Promise<unknown>) => {
    const err = (await p.catch((e: unknown) => e)) as HttpException;
    return [err.getStatus(), (err.getResponse() as { code?: string }).code];
  };

  it('без налаштувань — 404; до першого отримання запит не потрібен — 409', async () => {
    await expect(requests.create('le1', { reason: 'Причина' }, HR)).rejects.toThrow('ще не налаштовано');
    await pushKey();
    expect(await coded(requests.create('le1', { reason: 'Причина' }, HR))).toEqual([409, 'HR_FETCH_NOT_LOCKED']);
  });

  it('один відкритий запит; лист директору своєї юрособи — без причини й імен, лише посилання', async () => {
    await locked();
    const request = await requests.create('le1', { reason: 'Таємна причина з прізвищем Вигаданий' }, HR);
    expect(sendTo).toHaveBeenCalledTimes(1);
    const [to, subject, text] = sendTo.mock.calls[0] as [string[], string, string];
    expect(to).toEqual(['director@example.com']);
    expect(subject).toContain('є запит на повторне отримання даних з 1С');
    expect(text).toContain('/settings/legal-entities/le1/1c');
    for (const hidden of ['Таємна причина', 'Вигаданий', 'Кадровик', request.id]) {
      expect(`${subject}\n${text}`).not.toContain(hidden);
    }
    expect(await coded(requests.create('le1', { reason: 'Ще' }, HR))).toEqual([409, 'HR_FETCH_REQUEST_EXISTS']);
    expect(journal().filter((r) => r.entity === 'hr-sync-fetch-request')).toHaveLength(1);
    expect(JSON.stringify(journal())).not.toContain('Таємна причина');
  });

  it('вирішує директор або головний адміністратор; HR та адміністратор власного — ні', async () => {
    await locked();
    const request = await requests.create('le1', { reason: 'Причина' }, HR);
    expect(await coded(requests.decide('le1', request.id, 'APPROVED', {}, HR))).toEqual([403, 'HR_FETCH_OWN_REQUEST']);
    expect((await requests.list('le1', DIRECTOR))[0].canDecide).toBe(true);
    expect((await requests.list('le1', ADMIN))[0].canDecide).toBe(true);
    const rejected = await requests.decide('le1', request.id, 'REJECTED', { comment: 'Не на часі' }, ADMIN);
    expect(rejected).toMatchObject({ status: 'REJECTED', expiresAt: null, decisionComment: 'Не на часі' });
    expect(await coded(requests.decide('le1', request.id, 'APPROVED', {}, DIRECTOR))).toEqual([
      409,
      'HR_FETCH_REQUEST_DECIDED',
    ]);
    await expect(requests.decide('le1', 'nope', 'APPROVED', {}, DIRECTOR)).rejects.toThrow('Запит не знайдено');
    await expect(requests.decide('le2', request.id, 'APPROVED', {}, DIRECTOR)).rejects.toThrow('Запит не знайдено');
    expect((await service.view('le1')).fetchState).toBe('LOCKED');

    const own = await requests.create('le1', { reason: 'Сам прошу' }, ADMIN);
    expect(own.canDecide).toBe(false);
    expect(await coded(requests.decide('le1', own.id, 'APPROVED', {}, ADMIN))).toEqual([403, 'HR_FETCH_OWN_REQUEST']);
    expect((await requests.decide('le1', own.id, 'APPROVED', {}, DIRECTOR)).status).toBe('APPROVED');
  });

  it('директор: з явним підтвердженням — одразу погоджений запит (без листа); без нього — звичайний запит', async () => {
    await locked();
    const plain = await requests.create('le1', { reason: 'Подумаю' }, DIRECTOR);
    expect(plain).toMatchObject({ status: 'PENDING', canDecide: true });
    expect(sendTo).not.toHaveBeenCalled();
    await requests.decide('le1', plain.id, 'REJECTED', {}, DIRECTOR);
    const confirmed = await requests.create('le1', { reason: 'Потрібно оновити', confirmed: true }, DIRECTOR);
    expect(confirmed).toMatchObject({
      status: 'APPROVED',
      requestedBy: 'Директор Вигаданий',
      decidedBy: 'Директор Вигаданий',
    });
    expect(confirmed.expiresAt).toBeTruthy();
    expect((await service.view('le1')).fetchState).toBe('APPROVED');
    // «confirmed» of anybody else is ignored
    fetchRequests().rows.length = 0;
    expect((await requests.create('le1', { reason: 'Хочу', confirmed: true }, HR)).status).toBe('PENDING');
  });
});
