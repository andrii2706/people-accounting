import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import pg from 'pg';
import request from 'supertest';
import type { DataSource } from 'typeorm';

/**
 * 1C end to end, on the whole application and a real database: the data of 1C are taken ONCE per legal entity;
 * a repeat is refused (409 HR_FETCH_LOCKED) until the director of the legal entity (or the main administrator)
 * approves a request — and an approval permits exactly one fetch within 7 days. 1C itself is a stub (the OData
 * client is spied). Against a local Postgres only (TEST_PG), all people fictional; skipped when there is none.
 */
const BASE = process.env['TEST_PG'] ?? 'postgres://postgres:postgres@localhost:5432';
const DB = 'military_hr_sync_e2e';
const PASSWORD = 'Test-Oblik-2026!';
const ENTITY = 'a1111111-1111-4111-8111-111111111111';
const OTHER = 'b2222222-2222-4222-8222-222222222222';
const URL = `/api/legal-entities/${ENTITY}/hr-sync`;

/** Fictional people as 1C gives them. */
const PEOPLE = [
  {
    externalId: 'ref-1',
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
    externalId: 'ref-2',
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

describe('military-registry — 1С: одне отримання, повторне лише з погодження директора', () => {
  let app: INestApplication;
  let ds: DataSource;
  let pgAvailable = true;
  const http = () => request(app.getHttpServer());
  const cookies: Record<string, string> = {};

  async function signIn(email: string): Promise<string> {
    const res = await http().post('/api/auth/login').send({ email, password: PASSWORD });
    expect(res.status, `sign-in ${email}: ${JSON.stringify(res.body)}`).toBe(200);
    const set = res.headers['set-cookie'] as unknown as string[];
    return set.map((c) => c.split(';')[0]).join('; ');
  }

  const get = (who: string, path: string) => http().get(path).set('Cookie', cookies[who]);
  const post = (who: string, path: string, body: object = {}) =>
    http().post(path).set('Cookie', cookies[who]).send(body);
  // «Отримати» and the requests are limited per address and minute — every call of the test has its own one
  let caller = 0;
  const from = () => `203.0.113.${(caller++ % 250) + 1}`;
  const pull = (who: string) => post(who, `${URL}/pull`).set('X-Forwarded-For', from());
  const ask = (who: string, reason = 'Прийняли нових працівників', extra: object = {}) =>
    post(who, `${URL}/fetch-requests`, { reason, ...extra }).set('X-Forwarded-For', from());
  const state = async () => (await get('hr', URL)).body.fetchState as string;
  const settings = {
    system: 'ZUP',
    mode: 'ODATA',
    odataUrl: 'https://1c.example.com/zup',
    odataUser: 'reader',
    odataPassword: 'not-a-real-password',
    autoApply: false,
    militaryPolicy: 'FILL_EMPTY',
    importDismissed: false,
  };

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: `${BASE}/postgres` });
    try {
      await admin.connect();
    } catch {
      pgAvailable = false;
      return;
    }
    await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
    await admin.query(`CREATE DATABASE ${DB}`);
    await admin.end();
    process.env['DATABASE_URL'] = `${BASE}/${DB}`;
    process.env['MFA_REQUIRED_ROLES'] = 'none';
    process.env['DB_MIGRATIONS_RUN'] = 'true';
    process.env['ENFORCE_PAYMENT'] = 'false';
    process.env['KEP_VERIFIER'] = '';

    const { AppModule } = await import('./app.module.js');
    const { validationExceptionFactory } = await import('./common/validators/validators.js');
    // 1C is not there: the OData client answers with two fictional employees
    const { OneCODataClient } = await import('./hr-sync/odata/one-c-odata.client.js');
    vi.spyOn(OneCODataClient.prototype, 'profile').mockResolvedValue({
      profile: { title: 'ЗУП 3.1' },
      missing: [],
      fields: {},
    } as never);
    vi.spyOn(OneCODataClient.prototype, 'employees').mockResolvedValue(PEOPLE as never);

    const ref = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api');
    (app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }).set('trust proxy', true);
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        validationError: { target: true, value: false },
        exceptionFactory: validationExceptionFactory,
      }),
    );
    await app.init();
    const { DataSource: DataSourceClass } = await import('typeorm');
    ds = app.get(DataSourceClass);

    const entity = (id: string, code: string, name: string) => ({
      id,
      fullName: `Товариство з обмеженою відповідальністю «${name}»`,
      shortName: `ТОВ «${name}»`,
      edrpou: code,
      address: 'м. Тестове, вул. Уявна, 1',
      phone: '+380440000000',
      email: 'office@example.com',
      headPosition: 'Директор',
      headName: 'Вигаданий Директор Тестович',
      responsibleName: 'Відповідальна Обліковиця Тестова',
      responsiblePosition: 'Інспектор з кадрів',
      responsiblePhone: '+380500000009',
      notifyEmails: '',
    });
    await ds
      .getRepository('LegalEntity')
      .save([entity(ENTITY, '40000001', 'Вигадана'), entity(OTHER, '40000002', 'Інша')]);

    const hash = await bcrypt.hash(PASSWORD, 4);
    const user = (email: string, fullName: string, role: string, legalEntityId: string | null) => ({
      email,
      fullName,
      role,
      legalEntityId,
      passwordHash: hash,
      mustChangePassword: false,
      passwordChangedAt: new Date(),
      modules: ['oblik'],
    });
    await ds
      .getRepository('User')
      .save([
        user('admin@example.com', 'Адміністратор ТЕСТОВИЙ', 'ADMIN', null),
        user('director@example.com', 'Іван ДИРЕКТОРСЬКИЙ', 'DIRECTOR', ENTITY),
        user('manager@example.com', 'Марія АДМІНІСТРАТОРСЬКА', 'ENTITY_ADMIN', ENTITY),
        user('hr@example.com', 'Ольга ОБЛІКОВА', 'HR', ENTITY),
        user('stranger@example.com', 'Степан СТОРОННІЙ', 'DIRECTOR', OTHER),
      ]);
    for (const who of ['admin', 'director', 'manager', 'hr', 'stranger']) {
      cookies[who] = await signIn(`${who}@example.com`);
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('підключення: без «один раз / постійно» й розкладу; скасовані дії відсутні', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const old = await http()
      .put(URL)
      .set('Cookie', cookies['director'])
      .send({ ...settings, frequency: 'ONGOING', scheduleEnabled: true, scheduleHour: 6 });
    expect(old.status).toBe(400);
    const saved = await http().put(URL).set('Cookie', cookies['director']).send(settings);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ configured: true, mode: 'ODATA', fetchState: 'FREE', fetchedAt: null });
    for (const gone of ['frequency', 'scheduleEnabled', 'scheduleHour', 'completedAt']) {
      expect(saved.body).not.toHaveProperty(gone);
    }
    expect(JSON.stringify(saved.body)).not.toContain('not-a-real-password');
    expect((await post('director', `${URL}/reopen`)).status).toBe(404);
    // nothing to ask for before the first fetch
    const early = await ask('hr');
    expect([early.status, early.body.code]).toEqual([409, 'HR_FETCH_NOT_LOCKED']);
  });

  it('перше отримання — вільне: отримати → переглянути → застосувати', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const fetched = await pull('hr');
    expect(fetched.status, JSON.stringify(fetched.body)).toBe(200);
    expect(fetched.body).toMatchObject({ status: 'PENDING', source: 'ODATA_MANUAL' });
    expect(fetched.body.counts).toMatchObject({ total: 2, create: 2 });
    const review = await get('hr', `${URL}/batches/${fetched.body.id}`);
    expect(review.body.items).toHaveLength(2);
    const applied = await post('hr', `${URL}/batches/${fetched.body.id}/apply`);
    expect(applied.body.status).toBe('APPLIED');
    expect((await get('hr', '/api/employees')).status).toBe(200);
    expect(await ds.getRepository('Employee').countBy({ legalEntityId: ENTITY })).toBe(2);
    const view = await get('hr', URL);
    expect(view.body.fetchState).toBe('LOCKED');
    expect(view.body.fetchedAt).toBeTruthy();
  });

  it('друге отримання — 409 HR_FETCH_LOCKED, і зміна налаштувань блокування не знімає', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    for (const who of ['hr', 'manager', 'director', 'admin']) {
      const res = await pull(who);
      expect([res.status, res.body.code], who).toEqual([409, 'HR_FETCH_LOCKED']);
      expect(res.body.message).toContain('лише з погодження директора');
    }
    const changed = await http()
      .put(URL)
      .set('Cookie', cookies['director'])
      .send({ ...settings, odataUrl: 'https://other.example.com/zup', organizationCode: '40000001' });
    expect(changed.body.fetchState).toBe('LOCKED');
    expect((await pull('director')).status).toBe(409);
  });

  it('запит відповідального: причина обов’язкова (до 300 символів); погодити сам він не може', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    expect((await post('hr', `${URL}/fetch-requests`, {})).status).toBe(400);
    expect((await ask('hr', '   ')).status).toBe(400);
    expect((await ask('hr', 'я'.repeat(301))).status).toBe(400);
    const asked = await ask('hr', 'я'.repeat(300));
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    expect(asked.body).toMatchObject({ status: 'PENDING', requestedBy: 'Ольга ОБЛІКОВА', canDecide: false });
    expect(await state()).toBe('REQUESTED');
    const twice = await ask('manager');
    expect([twice.status, twice.body.code]).toEqual([409, 'HR_FETCH_REQUEST_EXISTS']);

    for (const who of ['hr', 'manager']) {
      for (const action of ['approve', 'reject']) {
        expect((await post(who, `${URL}/fetch-requests/${asked.body.id}/${action}`)).status, who).toBe(403);
      }
    }
    // a pending request permits nothing
    expect((await pull('hr')).status).toBe(409);
    // the director of another company does not even see that it exists
    expect((await get('stranger', `${URL}/fetch-requests`)).status).toBe(404);
    expect((await post('stranger', `${URL}/fetch-requests/${asked.body.id}/approve`)).status).toBe(404);
  });

  it('директор бачить запит (сторінка + сповіщення) і погоджує; погодження — рівно одне отримання', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const list = await get('director', `${URL}/fetch-requests`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ status: 'PENDING', canDecide: true });
    const inbox = await get('director', '/api/inbox');
    const todo = inbox.body.items.filter((i: { kind: string }) => i.kind === 'APPROVAL');
    expect(todo).toHaveLength(1);
    expect(todo[0]).toMatchObject({ link: 'HR_SYNC', legalEntityId: ENTITY });
    expect(JSON.stringify(todo)).not.toContain('яяя');
    const hrInbox = await get('hr', '/api/inbox');
    expect(hrInbox.body.items.some((i: { kind: string }) => i.kind === 'APPROVAL')).toBe(false);

    const approved = await post('director', `${URL}/fetch-requests/${list.body[0].id}/approve`, {
      comment: 'Погоджую',
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body).toMatchObject({
      status: 'APPROVED',
      decidedBy: 'Іван ДИРЕКТОРСЬКИЙ',
      decisionComment: 'Погоджую',
    });
    expect(Date.parse(approved.body.expiresAt) - Date.parse(approved.body.decidedAt)).toBe(7 * 24 * 3600_000);
    const again = await post('director', `${URL}/fetch-requests/${list.body[0].id}/reject`);
    expect([again.status, again.body.code]).toEqual([409, 'HR_FETCH_REQUEST_DECIDED']);
    expect(await state()).toBe('APPROVED');
    expect((await get('director', '/api/inbox')).body.items.some((i: { kind: string }) => i.kind === 'APPROVAL')).toBe(
      false,
    );

    const fetched = await pull('hr');
    expect(fetched.status, JSON.stringify(fetched.body)).toBe(200);
    const after = await get('hr', `${URL}/fetch-requests`);
    expect(after.body[0].status).toBe('USED');
    expect(after.body[0].usedAt).toBeTruthy();
    expect(await state()).toBe('LOCKED');
    const next = await pull('hr');
    expect([next.status, next.body.code]).toEqual([409, 'HR_FETCH_LOCKED']);
  });

  it('погодження, яким не скористалися за 7 днів, спливло — отримання відмовлено', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const asked = await ask('manager', 'Звірка після інвентаризації');
    await post('director', `${URL}/fetch-requests/${asked.body.id}/approve`);
    expect(await state()).toBe('APPROVED');
    await ds.query(`UPDATE "hr_sync_fetch_requests" SET "expiresAt" = now() - interval '1 minute' WHERE "id" = $1`, [
      asked.body.id,
    ]);
    const res = await pull('manager');
    expect([res.status, res.body.code]).toEqual([409, 'HR_FETCH_LOCKED']);
    expect(await state()).toBe('LOCKED');
    expect((await get('hr', `${URL}/fetch-requests`)).body[0].status).toBe('EXPIRED');
  });

  it('головний адміністратор теж вирішує — але не власний запит', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const first = await ask('hr', 'Перший запит');
    const rejected = await post('admin', `${URL}/fetch-requests/${first.body.id}/reject`, { comment: 'Не зараз' });
    expect(rejected.body).toMatchObject({ status: 'REJECTED', decidedBy: 'Адміністратор ТЕСТОВИЙ' });
    expect((await pull('hr')).status).toBe(409);

    const second = await ask('hr', 'Другий запит');
    const approved = await post('admin', `${URL}/fetch-requests/${second.body.id}/approve`);
    expect(approved.body.status).toBe('APPROVED');
    expect((await pull('hr')).status).toBe(200);
    expect((await pull('hr')).status).toBe(409);

    const own = await ask('admin', 'Запит адміністратора');
    expect(own.body).toMatchObject({ status: 'PENDING', canDecide: false });
    const self = await post('admin', `${URL}/fetch-requests/${own.body.id}/approve`);
    expect([self.status, self.body.code]).toEqual([403, 'HR_FETCH_OWN_REQUEST']);
    expect((await post('director', `${URL}/fetch-requests/${own.body.id}/reject`)).body.status).toBe('REJECTED');
  });

  it('директор починає сам: явне підтвердження записується як погоджений ним запит', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const confirmed = await ask('director', 'Оновили штатний розпис', { confirmed: true });
    expect(confirmed.body).toMatchObject({
      status: 'APPROVED',
      requestedBy: 'Іван ДИРЕКТОРСЬКИЙ',
      decidedBy: 'Іван ДИРЕКТОРСЬКИЙ',
    });
    expect((await pull('director')).status).toBe(200);
    expect((await pull('director')).status).toBe(409);
    // the same flag of anybody else is not an approval
    const hr = await ask('hr', 'Спроба', { confirmed: true });
    expect(hr.body.status).toBe('PENDING');
    await post('director', `${URL}/fetch-requests/${hr.body.id}/reject`);
  });

  it('усе в журналі: запити, рішення, використання й самі отримання', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const rows = (await ds.getRepository('AuditLog').find({ order: { createdAt: 'ASC' } })) as {
      entity: string;
      action: string;
      diff: Record<string, unknown>;
    }[];
    const requests = rows.filter((r) => r.entity === 'hr-sync-fetch-request');
    const moves = requests.map((r) => (r.diff['status'] as string[]).join('→'));
    expect(moves.filter((m) => m === '→PENDING' || m.endsWith('PENDING')).length).toBeGreaterThanOrEqual(5);
    expect(moves).toContain('PENDING→APPROVED');
    expect(moves).toContain('PENDING→REJECTED');
    expect(moves.filter((m) => m === 'APPROVED→USED')).toHaveLength(3);
    const fetches = rows.filter((r) => r.entity === 'legal-entity' && 'HR_SYNC_FETCH' in r.diff);
    expect(fetches).toHaveLength(4);
    expect(JSON.stringify(requests)).not.toContain('Прийняли нових');
  });

  it('вимкнення інтеграції блокування не знімає', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    expect((await http().delete(URL).set('Cookie', cookies['director'])).status).toBe(204);
    const off = await get('hr', URL);
    expect(off.body).toMatchObject({ configured: false, fetchState: 'LOCKED' });
    const back = await http().put(URL).set('Cookie', cookies['director']).send(settings);
    expect(back.body).toMatchObject({ configured: true, fetchState: 'LOCKED' });
    expect((await pull('hr')).status).toBe(409);
  });

  it('міграція: down() повертає колонки (як разове завантаження), up() — знову блокує тих, хто вже отримував', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    // later migrations (e.g. the employee versions) are undone first — until this one is reverted
    for (;;) {
      const [last] = await ds.query(`SELECT "name" FROM "migrations" ORDER BY "id" DESC LIMIT 1`);
      await ds.undoLastMigration();
      if (!last || String(last.name).startsWith('HrSyncSingleFetch')) break;
    }
    const [old] = await ds.query(
      `SELECT "frequency", "completedAt", "scheduleEnabled", "scheduleHour" FROM "hr_sync_settings" WHERE "legalEntityId" = $1`,
      [ENTITY],
    );
    expect(old).toMatchObject({ frequency: 'ONCE', scheduleEnabled: false, scheduleHour: 6 });
    expect(old.completedAt).toBeTruthy();
    // a company that worked in the former «ongoing» mode and has got data before
    await ds.query(
      `UPDATE "hr_sync_settings" SET "frequency" = 'ONGOING', "scheduleEnabled" = true, "completedAt" = NULL, "lastStatus" = 'APPLIED', "lastRunAt" = now() WHERE "legalEntityId" = $1`,
      [ENTITY],
    );
    await ds.query(`DELETE FROM "hr_sync_batches" WHERE "legalEntityId" = $1`, [ENTITY]);
    // …and one that was only set up and never got anything
    await ds.query(
      `INSERT INTO "hr_sync_settings" ("legalEntityId", "mode", "frequency", "scheduleEnabled") VALUES ($1, 'ODATA', 'ONGOING', true)`,
      [OTHER],
    );
    await ds.runMigrations();
    const rows: { legalEntityId: string; fetchedAt: Date | null }[] = await ds.query(
      `SELECT "legalEntityId", "fetchedAt" FROM "hr_sync_settings" ORDER BY "legalEntityId"`,
    );
    expect(rows.find((r) => r.legalEntityId === ENTITY)?.fetchedAt).toBeTruthy();
    expect(rows.find((r) => r.legalEntityId === OTHER)?.fetchedAt).toBeNull();
    expect((await pull('hr')).status).toBe(409);
    expect((await get('stranger', `/api/legal-entities/${OTHER}/hr-sync`)).body.fetchState).toBe('FREE');
  });
});
