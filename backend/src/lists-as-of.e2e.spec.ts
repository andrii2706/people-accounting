import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import JSZip from 'jszip';
import pg from 'pg';
import request from 'supertest';
import type { DataSource } from 'typeorm';

/**
 * «Списки персонального обліку» on a date, end to end, on the whole application and a real database: the page, the
 * formed lists («Сформувати»), their document, an extract and the operational report never show what happened after
 * the date. The reported case: hired on 01.07.2026 (order № 6к of 29.06.2026), dismissed on 31.08.2026 (order
 * № 13к), notices to the TCK of 02.07.2026 and 01.09.2026. Against a local Postgres only (TEST_PG), all people
 * fictional; skipped when there is none.
 */
const BASE = process.env['TEST_PG'] ?? 'postgres://postgres:postgres@localhost:5432';
const DB = 'military_lists_asof_e2e';
const PASSWORD = 'Test-Oblik-2026!';
const ENTITY = 'a1111111-1111-4111-8111-111111111111';
const TCK = 'c3333333-3333-4333-8333-333333333333';

const POSITION = 16;
const NOTICES = 17;
const HIRED = 'Заступник директора, з 01.07.2026 р., наказ № 6к від 29.06.2026 р.';
const DISMISSED = 'звільнений 31.08.2026 р., наказ № 13к від 31.08.2026 р.';
const HIRE_NOTICE = 'про призначення: вих. № 20260702-01 від 02.07.2026 р.';
const DISMISSAL_NOTICE = 'про звільнення: вих. № 20260901-01 від 01.09.2026 р.';
const MARK = 'Звільнено з роботи, завершено навчання (відраховано)';

/** A fictional employee as the form sends him. */
const person = (over: object) => ({
  gender: 'M',
  firstName: 'Петро',
  middleName: 'Іванович',
  birthDate: '1990-01-01',
  registeredAddress: 'м. Тестове, вул. Уявна, 1',
  passportType: 'ID_CARD',
  passportIssuedBy: '4610',
  passportIssuedAt: '2016-01-01',
  militaryRegistered: true,
  rankCode: 1,
  tckId: TCK,
  militaryDocuments: [{ type: 'Військовий квиток', series: 'АА', number: '123456', issuedBy: 'Уявний РТЦК та СП' }],
  ...over,
});

interface Row {
  employeeId: string;
  cells: string[];
  status: { position: string; positionSince: string | null; lastNoticeDate: string | null };
}

describe('military-registry — списки станом на дату: без майбутнього', () => {
  let app: INestApplication;
  let ds: DataSource;
  let pgAvailable = true;
  let cookie = '';
  let deputyId = '';
  let engineerId = '';
  let formedId = '';
  const http = () => request(app.getHttpServer());
  const get = (path: string) => http().get(path).set('Cookie', cookie);
  const post = (path: string, body: object = {}) => http().post(path).set('Cookie', cookie).send(body);
  const patch = (path: string, body: object = {}) => http().patch(path).set('Cookie', cookie).send(body);
  const lists = async (date: string) => (await get(`/api/reports/lists?date=${date}`)).body.rows as Row[];
  const rowOf = async (date: string, id: string) => (await lists(date)).find((r) => r.employeeId === id);
  /** The text of a .docx (word/document.xml without the markup). */
  const docxText = async (buffer: Buffer) => {
    const xml = await (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string');
    return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  };
  const binary = (path: string) =>
    get(path)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });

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

    await ds.getRepository('LegalEntity').save({
      id: ENTITY,
      fullName: 'Товариство з обмеженою відповідальністю «Вигадана»',
      shortName: 'ТОВ «Вигадана»',
      edrpou: '40000001',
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
    await ds.getRepository('Tck').save({
      id: TCK,
      name: 'Уявний РТЦК та СП',
      nameGenitive: 'Уявного РТЦК та СП',
      address: 'м. Тестове, вул. Військова, 2',
    });
    await ds.getRepository('User').save({
      email: 'hr@example.com',
      fullName: 'Ольга ОБЛІКОВА',
      role: 'HR',
      legalEntityId: ENTITY,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
      modules: ['oblik'],
    });
    const res = await http().post('/api/auth/login').send({ email: 'hr@example.com', password: PASSWORD });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    cookie = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('картки внесено сьогодні: прийняття, звільнення, переведення й повідомлення ТЦК — усе з минулими датами', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const deputy = await post(
      '/api/employees',
      person({
        lastName: 'Уявний',
        rnokpp: '3200000001',
        personnelNumber: '201',
        passportNumber: '000000001',
        position: 'заступник директора',
        hireDate: '2026-07-01',
        hireOrderNumber: '6к',
        hireOrderDate: '2026-06-29',
      }),
    );
    expect(deputy.status, JSON.stringify(deputy.body)).toBe(201);
    deputyId = deputy.body.id;
    const dismissed = await post(`/api/employees/${deputyId}/dismiss`, {
      dismissalDate: '2026-08-31',
      dismissalOrderNumber: '13к',
      dismissalOrderDate: '2026-08-31',
    });
    expect(dismissed.status, JSON.stringify(dismissed.body)).toBe(200);

    // works all the time; transferred on 01.10.2026
    const engineer = await post(
      '/api/employees',
      person({
        lastName: 'Вигаданий',
        rnokpp: '3200000002',
        personnelNumber: '202',
        passportNumber: '000000002',
        hireDate: '2026-03-02',
        hireOrderNumber: '2к',
        hireOrderDate: '2026-02-27',
        positions: [
          { position: 'інженер', department: 'Відділ А', since: '2026-03-02' },
          {
            position: 'головний інженер',
            department: 'Відділ А',
            since: '2026-10-01',
            orderNumber: '15к',
            orderDate: '2026-09-28',
          },
        ],
      }),
    );
    expect(engineer.status, JSON.stringify(engineer.body)).toBe(201);
    engineerId = engineer.body.id;

    for (const notice of [
      { number: '20260702-01', date: '2026-07-02', changeType: 'HIRE', effectiveDate: '2026-07-01' },
      { number: '20260901-01', date: '2026-09-01', changeType: 'DISMISSAL', effectiveDate: '2026-08-31' },
    ]) {
      const res = await post('/api/letters/external-notice', { employeeId: deputyId, ...notice });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }

    // today the card shows everything
    const today = (await rowOf(new Date().toISOString().slice(0, 10), deputyId))!;
    expect(today.cells[POSITION]).toBe(`${HIRED} / ${DISMISSED}`);
    expect(today.cells[NOTICES]).toBe(`${HIRE_NOTICE} / ${DISMISSAL_NOTICE}; ${MARK}`);
  });

  it('станом на 01.07.2026: особа працює — жодного звільнення, повідомлення про призначення є; посада другої особи — тодішня', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const rows = await lists('2026-07-01');
    expect(rows).toHaveLength(2);
    const deputy = rows.find((r) => r.employeeId === deputyId)!;
    expect(deputy.cells[POSITION]).toBe(HIRED);
    // column 18: the notice about the appointment is entered — it is there, though the letter is of 02.07
    expect(deputy.cells[NOTICES]).toBe(HIRE_NOTICE);
    expect(deputy.status.lastNoticeDate).toBe('2026-07-02');
    const engineer = rows.find((r) => r.employeeId === engineerId)!;
    expect(engineer.cells[POSITION]).toBe('Інженер, з 02.03.2026 р., наказ № 2к від 27.02.2026 р.');
    expect(engineer.status.position).toBe('інженер');
    // no column of any row has a date after 01.07.2026 — but the notice about the appointment of 01.07
    expect(
      rows
        .flatMap((r) => r.cells)
        .join(' | ')
        .replace(HIRE_NOTICE, ''),
    ).not.toMatch(/звільнен|Звільнено|13к|15к|головний|\d\d\.(0[89]|1[0-2])\.2026|(0[2-9]|[12]\d|3[01])\.07\.2026/);
    // the day before the hiring the person is not in the lists yet
    expect((await lists('2026-06-30')).map((r) => r.employeeId)).toEqual([engineerId]);
  });

  it('«Сформувати» на 01.07.2026: сформовані списки й їх документ — так само без майбутнього', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const formed = await post('/api/reports/lists/snapshots', { date: '2026-07-01' });
    expect(formed.status, JSON.stringify(formed.body)).toBe(201);
    expect(formed.body.total).toBe(2);
    formedId = formed.body.id;
    const snapshot = await get(`/api/reports/lists/snapshots/${formedId}`);
    const deputy = (snapshot.body.rows as Row[]).find((r) => r.employeeId === deputyId)!;
    expect(deputy.cells[POSITION]).toBe(HIRED);
    expect(deputy.cells[NOTICES]).toBe(HIRE_NOTICE);

    for (const path of [
      `/api/reports/lists/snapshots/${formedId}/docx`,
      '/api/reports/lists/docx?date=2026-07-01',
      `/api/reports/lists/docx?date=2026-07-01&tck=${TCK}`,
      `/api/reports/lists/docx?date=2026-07-01&ids=${deputyId}`,
    ]) {
      const doc = await binary(path);
      expect(doc.status, path).toBe(200);
      const text = await docxText(doc.body as Buffer);
      expect(text, path).toContain('наказ № 6к від 29.06.2026 р.');
      expect(text, path).toContain('20260702-01');
      expect(text, path).not.toMatch(/звільнений|Звільнено з роботи|13к|20260901-01|31\.08\.2026|01\.09\.2026/);
    }
  });

  it('станом на 02.07, 30.08, 31.08 і 01.09.2026 — що відомо на кожну дату', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const cells = async (date: string) => {
      const row = (await rowOf(date, deputyId))!;
      return [row.cells[POSITION], row.cells[NOTICES]];
    };
    expect(await cells('2026-07-02')).toEqual([HIRED, HIRE_NOTICE]);
    expect(await cells('2026-08-30')).toEqual([HIRED, HIRE_NOTICE]);
    // the day of the dismissal: dismissed; the notice about it (sent the next day) is entered — it is there
    expect(await cells('2026-08-31')).toEqual([
      `${HIRED} / ${DISMISSED}`,
      `${HIRE_NOTICE} / ${DISMISSAL_NOTICE}; ${MARK}`,
    ]);
    expect(await cells('2026-09-01')).toEqual([
      `${HIRED} / ${DISMISSED}`,
      `${HIRE_NOTICE} / ${DISMISSAL_NOTICE}; ${MARK}`,
    ]);
    // the transfer of the other person: from its date on
    expect((await rowOf('2026-09-30', engineerId))!.cells[POSITION]).toContain('Інженер, з 02.03.2026 р.');
    expect((await rowOf('2026-10-01', engineerId))!.cells[POSITION]).toBe(
      'Головний інженер, з 01.10.2026 р., наказ № 15к від 28.09.2026 р.',
    );
  });

  it('витяги й оперативна відомість на дату: хто працював того дня', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const extract = async (date: string) =>
      ((await get(`/api/reports/extracts?date=${date}`)).body as { tckId: string; total: number }[]).find(
        (x) => x.tckId === TCK,
      )?.total;
    expect(await extract('2026-07-01')).toBe(2);
    expect(await extract('2026-08-30')).toBe(2);
    // an extract has no one dismissed by the date, the day of the dismissal included
    expect(await extract('2026-08-31')).toBe(1);
    const dismissedDoc = await get(`/api/reports/lists/docx?date=2026-09-01&ids=${deputyId}`);
    expect(dismissedDoc.status).toBe(400);

    const operational = async (date: string) =>
      (await get(`/api/reports/operational?date=${date}`)).body.rows[0] as {
        total: number;
        hiredSince2020: number;
        dismissedSince2020: number;
      };
    expect(await operational('2026-06-30')).toMatchObject({ total: 1, hiredSince2020: 1, dismissedSince2020: 0 });
    expect(await operational('2026-07-01')).toMatchObject({ total: 2, hiredSince2020: 2, dismissedSince2020: 0 });
    expect(await operational('2026-09-01')).toMatchObject({ total: 1, hiredSince2020: 2, dismissedSince2020: 1 });
  });

  it('сформовані списки лишаються такими, якими їх сформовано: пізніші зміни картки їх не чіпають', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const changed = await patch(`/api/employees/${engineerId}`, {
      registeredAddress: 'м. Тестове, вул. Нова, 9',
      changeMeta: { notify: false },
    });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const snapshot = await get(`/api/reports/lists/snapshots/${formedId}`);
    const engineer = (snapshot.body.rows as Row[]).find((r) => r.employeeId === engineerId)!;
    expect(engineer.cells.join(' | ')).toContain('вул. Уявна, 1');
    expect(engineer.cells[POSITION]).toBe('Інженер, з 02.03.2026 р., наказ № 2к від 27.02.2026 р.');
  });
});
