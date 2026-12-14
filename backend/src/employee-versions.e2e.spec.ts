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
 * «Дані станом на дату» and «Повернути попередні дані» end to end, on the whole application and a real database:
 * every save of a card leaves a full encrypted version; the card is read as it was on a date; a version is restored
 * whole or by chosen fields — as a new version, with the checks and the consequences of an ordinary save; the
 * accountant and a user of another legal entity never get in. Against a local Postgres only (TEST_PG), all people
 * fictional; skipped when there is none.
 */
const BASE = process.env['TEST_PG'] ?? 'postgres://postgres:postgres@localhost:5432';
const DB = 'military_versions_e2e';
const PASSWORD = 'Test-Oblik-2026!';
const ENTITY = 'a1111111-1111-4111-8111-111111111111';
const OTHER = 'b2222222-2222-4222-8222-222222222222';

/** A fictional employee as the form sends him. */
const PERSON = {
  gender: 'M',
  lastName: 'Вигаданий',
  firstName: 'Петро',
  middleName: 'Іванович',
  birthDate: '1990-01-01',
  rnokpp: '3200000001',
  personnelNumber: '101',
  phone: '+380501110001',
  registeredAddress: 'м. Тестове, вул. Уявна, 1',
  passportType: 'ID_CARD',
  passportNumber: '000000001',
  passportIssuedBy: '4610',
  passportIssuedAt: '2016-01-01',
  position: 'Інженер',
  department: 'Відділ А',
  hireDate: '2020-01-01',
  militaryRegistered: true,
  rankCode: 1,
  militaryDocuments: [{ type: 'Військовий квиток', series: 'АА', number: '123456', issuedBy: 'Уявний РТЦК та СП' }],
  familyMembers: [
    { relation: 'SON', lastName: 'Вигаданий', firstName: 'Іван', middleName: 'Петрович', birthDate: '2015-05-05' },
  ],
};

interface Summary {
  id: string;
  number: number;
  source: string;
  current: boolean;
  changedFields: string[];
  restoredFromNumber: number | null;
}
interface Row {
  field: string;
  value: string;
  current: string;
  changed: boolean;
  restorable: boolean;
}

describe('military-registry — версії картки: дані станом на дату і повернення попередніх даних', () => {
  let app: INestApplication;
  let ds: DataSource;
  let pgAvailable = true;
  let employeeId = '';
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
  const patch = (who: string, path: string, body: object = {}) =>
    http().patch(path).set('Cookie', cookies[who]).send(body);
  const versionsUrl = () => `/api/employees/${employeeId}/versions`;
  const versions = async (who = 'hr') => (await get(who, versionsUrl())).body as Summary[];
  const version = async (number: number) => (await versions()).find((v) => v.number === number)!;
  const rows = (body: { sections: { rows: Row[] }[] }) => body.sections.flatMap((s) => s.rows);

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
    const ref = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api');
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
        user('hr@example.com', 'Ольга ОБЛІКОВА', 'HR', ENTITY),
        user('accountant@example.com', 'Ганна БУХГАЛТЕРСЬКА', 'ACCOUNTANT', ENTITY),
        user('stranger@example.com', 'Степан СТОРОННІЙ', 'HR', OTHER),
      ]);
    for (const who of ['admin', 'hr', 'accountant', 'stranger']) cookies[who] = await signIn(`${who}@example.com`);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('міграцію зареєстровано: таблиця версій є', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const done: { name: string }[] = await ds.query(
      `SELECT "name" FROM "migrations" WHERE "name" = 'EmployeeVersions1793530000000'`,
    );
    expect(done.map((m) => m.name)).toContain('EmployeeVersions1793530000000');
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM "employee_versions"`);
    expect(n).toBe(0);
  });

  it('кожне збереження картки — повна версія, зашифрована в базі', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const created = await post('hr', '/api/employees', PERSON);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    employeeId = created.body.id;

    const changed = await patch('hr', `/api/employees/${employeeId}`, {
      lastName: 'Тестовий',
      registeredAddress: 'м. Тестове, вул. Нова, 9',
      phone: '+380501110002',
      militaryDocuments: [{ type: 'Тимчасове посвідчення', series: 'ББ', number: '654321' }],
      changeMeta: { effectiveDate: '2026-11-01', basis: 'свідоцтво про зміну імені', notify: false },
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    // a save that changes nothing leaves no version
    expect((await patch('hr', `/api/employees/${employeeId}`, { lastName: 'Тестовий' })).status).toBe(200);

    const list = await versions();
    expect(list.map((v) => [v.number, v.source, v.current])).toEqual([
      [2, 'UPDATE', true],
      [1, 'CREATE', false],
    ]);
    expect(list[0].changedFields).toEqual(
      expect.arrayContaining(['Прізвище', 'Телефон', 'Адреса реєстрації', 'Військово-облікові документи']),
    );

    // at rest: one encrypted value per version — no surname, RNOKPP or address in plain text anywhere in the row
    const stored: Record<string, unknown>[] = await ds.query(
      `SELECT *, "effectiveDate"::text AS "effectiveDate" FROM "employee_versions" WHERE "employeeId" = $1 ORDER BY "number"`,
      [employeeId],
    );
    expect(stored).toHaveLength(2);
    for (const row of stored) {
      expect(String(row['data'])).toMatch(/^enc:v1:/);
      const text = JSON.stringify(row);
      for (const secret of ['Вигаданий', 'Тестовий', '3200000001', 'Уявна', '123456'])
        expect(text).not.toContain(secret);
    }
    expect(stored[1]).toMatchObject({ effectiveDate: '2026-11-01', basis: 'свідоцтво про зміну імені' });

    // «Історія змін» points at the version of each entry
    const trail = (await get('hr', `/api/employees/${employeeId}/audit`)).body as {
      action: string;
      versionNumber?: number;
    }[];
    expect(trail.find((t) => t.action === 'UPDATE')?.versionNumber).toBe(2);
    expect(trail.find((t) => t.action === 'CREATE')?.versionNumber).toBe(1);
  });

  it('дані станом на дату: картка, якою вона була, і відмінності від теперішньої', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    // the card was created «today»: for the test its first version took effect on 01.10.2026
    await ds.query(
      `UPDATE "employee_versions" SET "effectiveDate" = '2026-10-01' WHERE "employeeId" = $1 AND "number" = 1`,
      [employeeId],
    );
    const then = await get('hr', `${versionsUrl()}/as-of?date=2026-10-15`);
    expect(then.status, JSON.stringify(then.body)).toBe(200);
    expect(then.body).toMatchObject({ asOf: '2026-10-15', exact: true, fullName: 'Вигаданий Петро Іванович' });
    expect(then.body.version).toMatchObject({ number: 1, current: false });
    expect(then.body.differences).toBe(4);
    const byField = new Map(rows(then.body).map((r) => [r.field, r]));
    expect(byField.get('lastName')).toMatchObject({ value: 'Вигаданий', current: 'Тестовий', changed: true });
    expect(byField.get('rnokpp')).toMatchObject({ value: '3200000001', changed: false });
    expect(byField.get('militaryDocuments')?.value).toContain('АА');
    expect(byField.get('familyMembers')?.value).toContain('син — Вигаданий Іван Петрович');

    const later = await get('hr', `${versionsUrl()}/as-of?date=2026-11-15`);
    expect(later.body.version).toMatchObject({ number: 2, current: true });
    expect(later.body.differences).toBe(0);

    const early = await get('hr', `${versionsUrl()}/as-of?date=2025-01-01`);
    expect(early.body).toMatchObject({ exact: false });
    expect(early.body.version.number).toBe(1);

    expect((await get('hr', `${versionsUrl()}/as-of?date=2099-01-01`)).status).toBe(400);
    expect((await get('hr', `${versionsUrl()}/as-of`)).status).toBe(400);

    // one version from «Історія змін»: «було → стало»
    const second = await get('hr', `${versionsUrl()}/${(await version(2)).id}`);
    expect(second.body.previousNumber).toBe(1);
    expect(second.body.changes).toEqual(
      expect.arrayContaining([{ field: 'lastName', label: 'Прізвище', from: 'Вигаданий', to: 'Тестовий' }]),
    );
  });

  it('права: бухгалтер — ніколи; користувач іншої юрособи — «не знайдено»', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const first = await version(1);
    for (const path of [versionsUrl(), `${versionsUrl()}/as-of?date=2026-10-15`, `${versionsUrl()}/${first.id}`]) {
      const res = await get('accountant', path);
      expect([res.status, res.body.code], path).toEqual([403, 'PAYMENTS_ONLY']);
      expect((await get('stranger', path)).status, path).toBe(404);
    }
    const body = { reason: 'Спроба' };
    const byAccountant = await post('accountant', `${versionsUrl()}/${first.id}/restore`, body);
    expect([byAccountant.status, byAccountant.body.code]).toEqual([403, 'PAYMENTS_ONLY']);
    expect((await post('stranger', `${versionsUrl()}/${first.id}/restore`, body)).status).toBe(404);
    expect((await http().get(versionsUrl())).status).toBe(401);
    expect(await versions()).toHaveLength(2);
  });

  it('повернення без причини або з невідомим полем — відмова', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const first = await version(1);
    const url = `${versionsUrl()}/${first.id}/restore`;
    const noReason = await post('hr', url, {});
    expect(noReason.status).toBe(400);
    expect(JSON.stringify(noReason.body)).toContain('Вкажіть причину повернення');
    expect((await post('hr', url, { reason: '   ' })).status).toBe(400);
    const wrongField = await post('hr', url, { reason: 'Перевірка', fields: ['email'] });
    expect(wrongField.status).toBe(400);
    expect(String(wrongField.body.message)).toContain('Email');
    expect((await post('hr', url, { reason: 'Перевірка', fields: [] })).status).toBe(400);
    expect(await versions()).toHaveLength(2);
  });

  it('часткове повернення: лише обрані поля, нова версія, запис у журналі', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const first = await version(1);
    const res = await post('hr', `${versionsUrl()}/${first.id}/restore`, {
      fields: ['phone'],
      reason: 'Номер змінили помилково',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ phone: '+380501110001', lastName: 'Тестовий' });
    const list = await versions();
    expect(list[0]).toMatchObject({ number: 3, source: 'RESTORE', restoredFromNumber: 1, changedFields: ['Телефон'] });
    const [stored] = await ds.query(
      `SELECT "reason", "restoredFromId" FROM "employee_versions" WHERE "employeeId" = $1 AND "number" = 3`,
      [employeeId],
    );
    expect(stored).toEqual({ reason: 'Номер змінили помилково', restoredFromId: first.id });
    const trail = (await get('hr', `/api/employees/${employeeId}/audit`)).body as {
      action: string;
      actionLabel: string;
      versionNumber?: number;
    }[];
    expect(trail[0]).toMatchObject({ action: 'RESTORE', actionLabel: 'Повернуто попередні дані', versionNumber: 3 });
  });

  it('повернення всієї картки: ті самі наслідки, що й у редагування — зміни в черзі повідомлень ТЦК', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const first = await version(1);
    const before = (await get('hr', '/api/employees/changes/pending')).body as { type: string }[];
    expect(before.filter((c) => c.type === 'LAST_NAME')).toHaveLength(0);

    const res = await post('hr', `${versionsUrl()}/${first.id}/restore`, {
      reason: 'Зміну прізвища внесли не в ту картку',
      changeMeta: { effectiveDate: '2026-11-20', basis: 'службова записка № 3' },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ lastName: 'Вигаданий', registeredAddress: 'м. Тестове, вул. Уявна, 1' });
    expect(res.body.militaryDocuments).toHaveLength(1);
    expect(res.body.militaryDocuments[0]).toMatchObject({ series: 'АА', number: '123456' });

    const pending = (await get('hr', '/api/employees/changes/pending')).body as {
      type: string;
      effectiveDate: string;
      basis: string;
      newValue: string;
    }[];
    expect(pending.find((c) => c.type === 'LAST_NAME')).toMatchObject({
      newValue: 'Вигаданий',
      effectiveDate: '2026-11-20',
      basis: 'службова записка № 3',
    });
    expect(pending.some((c) => c.type === 'REGISTERED_ADDRESS')).toBe(true);

    // nothing is removed: four versions, the first one reads as the card again
    const list = await versions();
    expect(list.map((v) => [v.number, v.source])).toEqual([
      [4, 'RESTORE'],
      [3, 'RESTORE'],
      [2, 'UPDATE'],
      [1, 'CREATE'],
    ]);
    expect(list.find((v) => v.number === 1)?.current).toBe(true);
    const again = await post('hr', `${versionsUrl()}/${first.id}/restore`, { reason: 'Ще раз' });
    expect(again.status).toBe(400);
    expect(String(again.body.message)).toContain('повертати нічого');
  });

  it('та сама перевірка, що й під час збереження: повернення, яке ламає правила картки, не проходить', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const booklet = await patch('hr', `/api/employees/${employeeId}`, {
      passportType: 'BOOK',
      passportSeries: 'КС',
      passportNumber: '123456',
      passportIssuedBy: 'Уявним РВ УМВС',
      changeMeta: { notify: false },
    });
    expect(booklet.status, JSON.stringify(booklet.body)).toBe(200);
    const withBooklet = (await versions())[0];
    const idCard = await patch('hr', `/api/employees/${employeeId}`, {
      passportType: 'ID_CARD',
      passportSeries: '',
      passportNumber: '000000001',
      passportIssuedBy: '4610',
      changeMeta: { notify: false },
    });
    expect(idCard.status, JSON.stringify(idCard.body)).toBe(200);
    const count = (await versions()).length;

    const res = await post('hr', `${versionsUrl()}/${withBooklet.id}/restore`, {
      fields: ['passportSeries'],
      reason: 'Лише серія',
    });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      expect.objectContaining({ field: 'passportSeries', message: 'У ID-картки серії немає' }),
    ]);
    expect(await versions()).toHaveLength(count);
  });

  it('унікальність: РНОКПП, який уже має інший працівник, не повертається; кадровик РНОКПП не повертає взагалі', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    // the administrator corrects the RNOKPP, then another person gets the old one
    const fixed = await patch('admin', `/api/employees/${employeeId}`, { rnokpp: '3200000002' });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(200);
    const other = await post('hr', '/api/employees', {
      ...PERSON,
      lastName: 'Інший',
      firstName: 'Семен',
      personnelNumber: '102',
      passportNumber: '000000002',
      militaryDocuments: [],
      familyMembers: [],
    });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
    const first = await version(1);
    const url = `${versionsUrl()}/${first.id}/restore`;

    const byHr = await post('hr', url, { fields: ['rnokpp'], reason: 'Повернути РНОКПП' });
    expect(byHr.status).toBe(409);
    const taken = await post('admin', url, { fields: ['rnokpp'], reason: 'Повернути РНОКПП' });
    expect(taken.status).toBe(409);
    expect(String(taken.body.message)).toContain('Не можна повернути РНОКПП');

    // the other card is corrected — now only the administrator may restore the RNOKPP (as with an edit)
    expect((await patch('admin', `/api/employees/${other.body.id}`, { rnokpp: '3200000003' })).status).toBe(200);
    const locked = await post('hr', url, { fields: ['rnokpp'], reason: 'Повернути РНОКПП' });
    expect(locked.status).toBe(400);
    expect(JSON.stringify(locked.body)).toContain('виправити може адміністратор');
    const ok = await post('admin', url, { fields: ['rnokpp'], reason: 'Повернути РНОКПП' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.rnokpp).toBe('3200000001');
  });

  it('журнал: перегляд версії — лише ідентифікатори, без персональних даних', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const views: { diff: Record<string, unknown> }[] = await ds.query(
      `SELECT "diff" FROM "audit_log" WHERE "entity" = 'employee' AND "entityId" = $1 AND "action" = 'VIEW' AND "diff" ? 'version'`,
      [employeeId],
    );
    expect(views.length).toBeGreaterThan(0);
    for (const v of views) expect(Object.keys(v.diff)).toEqual(['version']);
  });
});
