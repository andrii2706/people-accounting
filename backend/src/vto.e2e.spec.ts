import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import pg from 'pg';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { todayIso } from './common/utils/dates.utils.js';
import { readVtoSnapshot } from './vto/utils/vto-letter.utils.js';

/**
 * «Транспорт (ВТО)» end to end, on the whole application and a real database: the settings of the statement (the
 * heads' contacts encrypted at rest), the vehicles (plates normalized, unique among those not taken off the books),
 * the preview on a date, the letter «Відомість ВТО» with the statement frozen into it, the deadline, the access of the
 * accountant and of another legal entity. Against a local Postgres only (TEST_PG), all people fictional; skipped
 * when there is none.
 */
const BASE = process.env['TEST_PG'] ?? 'postgres://postgres:postgres@localhost:5432';
const DB = 'military_vto_e2e';
const PASSWORD = 'Test-Oblik-2026!';
const ENTITY = 'a1111111-1111-4111-8111-111111111111';
const OTHER = 'b2222222-2222-4222-8222-222222222222';
const TCK = 'c3333333-3333-4333-8333-333333333333';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** A fictional driver as the form sends him. */
const DRIVER = {
  gender: 'M',
  lastName: 'Водієнко',
  firstName: 'Степан',
  middleName: 'Петрович',
  birthDate: '1985-03-04',
  rnokpp: '3200000011',
  personnelNumber: '201',
  phone: '+380501110011',
  registeredAddress: 'м. Тестове, вул. Реєстрова, 1',
  actualAddress: 'м. Тестове, вул. Фактична, 2',
  passportType: 'ID_CARD',
  passportNumber: '000000011',
  passportIssuedBy: '4610',
  passportIssuedAt: '2016-01-01',
  position: 'Водій',
  department: 'Гараж',
  hireDate: '2020-01-01',
  militaryRegistered: true,
  rankCode: 1,
  vos: '837',
  isDriver: true,
};

describe('military-registry — транспорт (ВТО): реквізити, транспорт, відомість у листі', () => {
  let app: INestApplication;
  let ds: DataSource;
  let pgAvailable = true;
  let driverId = '';
  let vehicleId = '';
  let letterId = '';
  let storageDir = '';
  const today = todayIso();
  const http = () => request(app.getHttpServer());
  const cookies: Record<string, string> = {};
  const vto = (path = '', entity = ENTITY) => `/api/legal-entities/${entity}/vto${path}`;

  async function signIn(email: string): Promise<string> {
    const res = await http().post('/api/auth/login').send({ email, password: PASSWORD });
    expect(res.status, `sign-in ${email}: ${JSON.stringify(res.body)}`).toBe(200);
    const set = res.headers['set-cookie'] as unknown as string[];
    return set.map((c) => c.split(';')[0]).join('; ');
  }

  const get = (who: string, path: string) => http().get(path).set('Cookie', cookies[who]);
  const post = (who: string, path: string, body: object = {}) =>
    http().post(path).set('Cookie', cookies[who]).send(body);
  const put = (who: string, path: string, body: object = {}) => http().put(path).set('Cookie', cookies[who]).send(body);
  const patch = (who: string, path: string, body: object = {}) =>
    http().patch(path).set('Cookie', cookies[who]).send(body);
  /** The body of a file download as a buffer. */
  const download = (who: string, path: string) =>
    get(who, path)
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
    // the frozen documents go to a throwaway folder, never into the project
    process.env['STORAGE_DRIVER'] = 'local';
    storageDir = mkdtempSync(join(tmpdir(), 'vto-e2e-'));
    // the local driver resolves the folder against the working directory
    process.env['STORAGE_LOCAL_DIR'] = relative(process.cwd(), storageDir);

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
      postalCode: '01001',
      phone: '+380440000000',
      email: 'office@example.com',
      letterNumberPrefix: 'ВО-',
      headPosition: 'Директор',
      headName: 'Вигаданий Директор Тестович',
      responsibleName: 'Відповідальна Обліковиця Тестова',
      responsiblePosition: 'Інспектор з кадрів',
      responsiblePhone: '+380500000009',
      notifyEmails: '',
    });
    await ds
      .getRepository('LegalEntity')
      .save([entity(ENTITY, '40000011', 'Вигадана'), entity(OTHER, '40000012', 'Інша')]);
    await ds.getRepository('Tck').save({
      id: TCK,
      name: 'Уявний РТЦК та СП',
      nameGenitive: 'Уявного РТЦК та СП',
      address: 'м. Тестове, вул. Військова, 5',
      postalCode: '01002',
      email: 'tck@example.com',
      isActive: true,
    });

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
        user('hr@example.com', 'Ольга ОБЛІКОВА', 'HR', ENTITY),
        user('accountant@example.com', 'Ганна БУХГАЛТЕРСЬКА', 'ACCOUNTANT', ENTITY),
        user('stranger@example.com', 'Степан СТОРОННІЙ', 'HR', OTHER),
      ]);
    for (const who of ['hr', 'accountant', 'stranger']) cookies[who] = await signIn(`${who}@example.com`);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (storageDir) rmSync(storageDir, { recursive: true, force: true });
  });

  it('міграцію зареєстровано: таблиці транспорту й реквізитів, позначка «Водій» у картці', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const done: { name: string }[] = await ds.query(`SELECT "name" FROM "migrations"`);
    expect(done.map((m) => m.name)).toContain('VtoTransport1793540000000');
    const created = await post('hr', '/api/employees', DRIVER);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.isDriver).toBe(true);
    driverId = created.body.id;
  });

  it('реквізити: спершу директор з реквізитів юрособи; збереження — злиття; контакти керівників — зашифровано', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const initial = await get('hr', vto('/settings'));
    expect(initial.status, JSON.stringify(initial.body)).toBe(200);
    expect(initial.body).toMatchObject({ legalEntityId: ENTITY, tckId: null, ownershipForm: '' });
    expect(initial.body.contacts).toEqual([
      expect.objectContaining({ role: 'HEAD', fullName: 'Вигаданий Директор Тестович', officePhone: '+380440000000' }),
    ]);
    expect(initial.body.defaults).toEqual({ tck: false, headContact: true });

    // «Тара та ремонт» first: only its keys — the director shown by default is not stored
    const equipment = await put('hr', vto('/settings'), {
      containers: { available: { canisters: 4 }, assigned: { canisters: 2 } },
      repairs: [{ specialization: 'Вантажні автомобілі', vehiclesMedium: 3, repairPlaces: 1 }],
    });
    expect(equipment.status, JSON.stringify(equipment.body)).toBe(200);
    expect(equipment.body.defaults).toEqual({ tck: false, headContact: true });
    const [afterEquipment] = await ds.query(
      `SELECT "tckId", "contacts" FROM "vto_settings" WHERE "legalEntityId" = $1`,
      [ENTITY],
    );
    expect(afterEquipment).toMatchObject({ tckId: null, contacts: '' });

    const saved = await put('hr', vto('/settings'), {
      tckId: TCK,
      ownershipForm: 'приватна власність, торгівля',
      garageLocation: 'м. Тестове, вул. Гаражна, 2',
      contacts: [
        {
          role: 'HEAD',
          position: 'Директор',
          fullName: 'Вигаданий Директор Тестович',
          officePhone: '+380440000000',
          address: 'м. Тестове, вул. Приватна, 7',
          mobilePhone: '+380500000001',
        },
      ],
      alertPhone: '+380440000002',
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ tckId: TCK, alertPhone: '+380440000002' });
    expect(saved.body.defaults).toEqual({ tck: false, headContact: false });
    // the equipment saved before is kept by the requisites save
    expect(saved.body.containers.available.canisters).toBe(4);
    expect(saved.body.repairs).toHaveLength(1);

    const [row] = await ds.query(`SELECT "contacts" FROM "vto_settings" WHERE "legalEntityId" = $1`, [ENTITY]);
    expect(String(row.contacts)).toMatch(/^enc:v1:/);
    expect(String(row.contacts)).not.toContain('Приватна');
    const audit = await ds.query(`SELECT diff FROM audit_log WHERE entity = 'vto-settings'`);
    expect(JSON.stringify(audit)).not.toContain('Приватна');
  });

  it('транспорт: знак нормалізовано; той самий знак латиницею — 409; працівник чужої юрособи — 400', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const created = await post('hr', vto('/vehicles'), {
      type: 'Вантажний автомобіль',
      brand: 'Уявна-100',
      plateNumber: 'вс 0001 аа',
      technicalCondition: 'справний',
      manufactureYear: 2015,
      residualValue: 120.5,
      acquiredAt: '2020-01-01',
      driverEmployeeId: driverId,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({
      plateNumber: 'ВС0001АА',
      residualValue: 120.5,
      driverName: 'Водієнко Степан Петрович',
    });
    vehicleId = created.body.id;

    const twin = await post('hr', vto('/vehicles'), {
      type: 'Легковий автомобіль',
      brand: 'Інша',
      plateNumber: 'BC0001AA',
    });
    expect(twin.status).toBe(409);
    expect(twin.body.message).toContain('номерним знаком');

    const strangerCard = await post('stranger', '/api/employees', {
      ...DRIVER,
      rnokpp: '3200000012',
      personnelNumber: '301',
      passportNumber: '000000012',
    });
    expect(strangerCard.status, JSON.stringify(strangerCard.body)).toBe(201);
    const foreign = await post('hr', vto('/vehicles'), {
      type: 'Причіп',
      brand: 'Уявний-П',
      driverEmployeeId: strangerCard.body.id,
    });
    expect(foreign.status).toBe(400);
    expect(foreign.body.errors).toEqual([expect.objectContaining({ field: 'driverEmployeeId' })]);

    const list = await get('hr', vto('/vehicles'));
    expect(list.body.map((v: { id: string }) => v.id)).toEqual([vehicleId]);
    // the journal keeps ids only — no plate, no name
    const audit = JSON.stringify(await ds.query(`SELECT diff FROM audit_log WHERE entity = 'vto-vehicle'`));
    expect(audit).not.toContain('ВС0001АА');
    expect(audit).not.toContain('Водієнко');
  });

  it('перегляд на дату: транспорт, громадянин, водії; строк — ще не надіслано', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const preview = await get('hr', `${vto('/preview')}?date=${today}`);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.snapshot).toMatchObject({
      reportDate: today,
      tckName: 'Уявний РТЦК та СП',
      driversTotal: 1,
      driversLiable: 1,
      vehicles: [
        {
          plateNumber: 'ВС0001АА',
          person: {
            fullName: 'Водієнко Степан Петрович',
            birthYear: '1985',
            vos: '837',
            address: 'м. Тестове, вул. Фактична, 2',
          },
        },
      ],
    });
    expect((await get('hr', `${vto('/preview')}?date=2019-12-31`)).body.snapshot.vehicles).toEqual([]);
    const deadline = await get('hr', vto('/deadline'));
    expect(deadline.status).toBe(200);
    expect(deadline.body).toMatchObject({ sent: false, lastLetter: null });
    expect(['06-20', '12-20']).toContain(deadline.body.deadline.slice(5));
  });

  it('лист «Відомість ВТО»: знімок у листі не змінюється, коли транспорт змінили пізніше', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const created = await post('hr', '/api/letters/vto', { reportDate: today });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ type: 'VTO_STATEMENT', tckId: TCK, legalEntityId: ENTITY, status: 'DRAFT' });
    expect(created.body.subject).toContain('Відомість про наявність і технічний стан транспортних засобів і техніки');
    // the API shows the counts only — never the statement with the people
    expect(created.body.params).not.toHaveProperty('vto');
    expect(created.body.params.vtoSummary).toEqual({
      reportDate: today,
      vehicles: 1,
      driversTotal: 1,
      driversLiable: 1,
      tckName: 'Уявний РТЦК та СП',
    });
    letterId = created.body.id;
    // at rest: the snapshot is encrypted — no name, address or plate in plain text in the column
    const storedParams = async () =>
      ((await ds.query(`SELECT params FROM "outgoing_letters" WHERE id = $1`, [letterId])) as { params: object }[])[0]
        .params;
    const params = await storedParams();
    expect((params as { vto: string }).vto).toMatch(/^enc:v1:/);
    for (const secret of ['Водієнко', 'Фактична', 'ВС0001АА', 'Приватна', '+380500000001'])
      expect(JSON.stringify(params)).not.toContain(secret);
    expect(readVtoSnapshot(params)?.vehicles[0]).toMatchObject({ brand: 'Уявна-100', plateNumber: 'ВС0001АА' });

    const changed = await patch('hr', vto(`/vehicles/${vehicleId}`), { brand: 'Уявна-200', disposedAt: today });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const letter = await get('hr', `/api/letters/${letterId}`);
    expect(letter.body.params).not.toHaveProperty('vto');
    expect(letter.body.params.vtoSummary.vehicles).toBe(1);
    expect(readVtoSnapshot(await storedParams())?.vehicles).toEqual([expect.objectContaining({ brand: 'Уявна-100' })]);
    expect((await get('hr', `${vto('/preview')}?date=${today}`)).body.snapshot.vehicles).toEqual([]);

    const filtered = await get('hr', '/api/letters?type=VTO_STATEMENT');
    expect(filtered.status).toBe(200);
    expect(filtered.body.map((l: { id: string }) => l.id)).toEqual([letterId]);
    expect(filtered.body[0].params).not.toHaveProperty('vto');
    expect((await get('hr', vto('/deadline'))).body).toMatchObject({ sent: false, lastLetter: { id: letterId } });
  });

  it('без ТЦК — 400 біля поля tckId; чужа юрособа — «не знайдено»', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const res = await post('stranger', '/api/letters/vto', { reportDate: today });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      expect.objectContaining({
        field: 'tckId',
        message: 'Оберіть ТЦК, якому подається відомість, у реквізитах відомості ВТО',
      }),
    ]);
    expect((await get('stranger', vto('/vehicles'))).status).toBe(404);
    expect((await get('stranger', `/api/letters/${letterId}`)).status).toBe(404);
  });

  it('дата відомості в майбутньому — 400: перегляд, .docx і лист', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    for (const path of [vto('/preview'), vto('/statement/docx')]) {
      const res = await get('hr', `${path}?date=${tomorrow}`);
      expect(res.status, path).toBe(400);
      expect(res.body.message).toBe('Дата не може бути в майбутньому');
    }
    const letter = await post('hr', '/api/letters/vto', { reportDate: tomorrow });
    expect(letter.status).toBe(400);
    expect(letter.body.errors).toEqual([
      expect.objectContaining({ field: 'reportDate', message: 'Дата не може бути в майбутньому' }),
    ]);
  });

  it('бухгалтер: 403 на транспорт, реквізити, перегляд, строк і лист ВТО', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    for (const path of [vto('/vehicles'), vto('/settings'), vto('/preview'), vto('/deadline')]) {
      const res = await get('accountant', path);
      expect(res.status, path).toBe(403);
      expect(res.body.code).toBe('PAYMENTS_ONLY');
    }
    expect((await post('accountant', vto('/vehicles'), { type: 'Причіп', brand: 'Х' })).status).toBe(403);
    expect((await post('accountant', '/api/letters/vto', { reportDate: today })).status).toBe(403);
  });

  // depends on the document builder (documents/vto.builder.ts): 200 and a .docx / .zip once it is in place
  it('документ, опис ф107, «Для пошти», фіксація для підпису; надіслано — строк виконано', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const doc = await download('hr', `/api/letters/${letterId}/docx`);
    expect(doc.status, String(doc.body)).toBe(200);
    expect(doc.headers['content-type']).toContain(DOCX);
    expect(decodeURIComponent(doc.headers['content-disposition'])).toContain('Відомість ВТО');
    const inventory = await download('hr', `/api/letters/${letterId}/inventory`);
    expect(inventory.status).toBe(200);
    expect(inventory.headers['content-type']).toContain(DOCX);
    const pack = await download('hr', `/api/letters/${letterId}/post-package`);
    expect(pack.status).toBe(200);
    expect(pack.headers['content-type']).toContain('zip');

    // frozen for signing: exactly that file from now on
    const frozen = await post('hr', `/api/letters/${letterId}/freeze`);
    expect([200, 201]).toContain(frozen.status);
    const once = await download('hr', `/api/letters/${letterId}/docx`);
    const twice = await download('hr', `/api/letters/${letterId}/docx`);
    expect(once.status).toBe(200);
    expect(Buffer.compare(once.body as Buffer, twice.body as Buffer)).toBe(0);
    const [stored] = await ds.query(`SELECT "documentSha256" FROM "outgoing_letters" WHERE id = $1`, [letterId]);
    expect(
      createHash('sha256')
        .update(once.body as Buffer)
        .digest('hex'),
    ).toBe(stored.documentSha256);

    const sent = await post('hr', `/api/letters/${letterId}/mark-sent`, { method: 'HAND' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect((await get('hr', vto('/deadline'))).body).toMatchObject({
      sent: true,
      lastLetter: { id: letterId, status: 'SENT' },
    });
  });

  it('відомість .docx на дату й список водіїв: доступ, чужа юрособа, аудит без персональних даних', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const doc = await download('hr', `${vto('/statement/docx')}?date=${today}`);
    expect(doc.status, String(doc.body)).toBe(200);
    expect(doc.headers['content-type']).toContain(DOCX);
    expect(decodeURIComponent(doc.headers['content-disposition'])).toContain(
      `Відомість ВТО ТОВ «Вигадана» ${today}.docx`,
    );
    expect((await get('accountant', vto('/statement/docx'))).status).toBe(403);
    expect((await get('stranger', vto('/statement/docx'))).status).toBe(404);
    expect((await get('stranger', vto('/drivers'))).status).toBe(404);
    expect((await get('accountant', vto('/drivers'))).status).toBe(403);

    const drivers = await get('hr', vto('/drivers'));
    expect(drivers.status, JSON.stringify(drivers.body)).toBe(200);
    expect(drivers.body).toEqual([
      expect.objectContaining({ id: driverId, fullName: 'Водієнко Степан Петрович', vos: '837', liable: true }),
    ]);
    // his vehicle was taken off the books today by the earlier step
    expect(drivers.body[0].vehicleIds).toEqual([]);

    const audit = JSON.stringify(
      await ds.query(`SELECT * FROM audit_log WHERE entity = 'vto-statement' AND action = 'EXPORT'`),
    );
    expect(audit).toContain(ENTITY);
    expect(audit).not.toContain('Водієнко');
  });

  it('відчуження (п. 15, 7 днів): підстава і кому, повідомлення ТЦК зі знімком, надіслано — строк виконано', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const done: { name: string }[] = await ds.query(`SELECT "name" FROM "migrations"`);
    expect(done.map((m) => m.name)).toContain('VtoDisposalNotice1793590000000');
    // the vehicle was taken off the books today by an earlier step
    const sold = await patch('hr', vto(`/vehicles/${vehicleId}`), {
      disposalBasis: 'SOLD',
      disposedTo: 'ТОВ «Покупець», код 40000099',
    });
    expect(sold.status, JSON.stringify(sold.body)).toBe(200);
    expect(sold.body).toMatchObject({
      disposedAt: today,
      disposalBasis: 'SOLD',
      disposedTo: 'ТОВ «Покупець», код 40000099',
    });
    // at rest: the new owner is encrypted
    const [row] = await ds.query(`SELECT "disposedTo" FROM "vto_vehicles" WHERE id = $1`, [vehicleId]);
    expect(row.disposedTo).toMatch(/^enc:v1:/);
    const listed = (await get('hr', vto('/vehicles'))).body.find((v: { id: string }) => v.id === vehicleId);
    expect(listed).toMatchObject({ disposalNotice: null, disposalNoticeDue: expect.any(String) });

    expect((await post('accountant', '/api/letters/vto-disposal', { vehicleIds: [vehicleId] })).status).toBe(403);
    expect((await post('stranger', '/api/letters/vto-disposal', { vehicleIds: [vehicleId] })).status).toBe(404);
    const created = await post('hr', '/api/letters/vto-disposal', { vehicleIds: [vehicleId] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({
      type: 'VTO_DISPOSAL_NOTICE',
      tckId: TCK,
      legalEntityId: ENTITY,
      params: { vtoDisposalRefs: [{ vehicleId, disposedAt: today }] },
    });
    expect(created.body.params).not.toHaveProperty('vtoDisposal');
    const [stored] = await ds.query(`SELECT params FROM "outgoing_letters" WHERE id = $1`, [created.body.id]);
    expect(stored.params.vtoDisposal).toMatch(/^enc:v1:/);
    expect(JSON.stringify(stored.params)).not.toContain('Покупець');

    const doc = await download('hr', `/api/letters/${created.body.id}/docx`);
    expect(doc.status, String(doc.body)).toBe(200);
    expect(doc.headers['content-type']).toContain(DOCX);
    expect((await download('hr', `/api/letters/${created.body.id}/inventory`)).status).toBe(200);
    const sent = await post('hr', `/api/letters/${created.body.id}/mark-sent`, { method: 'HAND' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const after = (await get('hr', vto('/vehicles'))).body.find((v: { id: string }) => v.id === vehicleId);
    expect(after).toMatchObject({ disposalNotice: { id: created.body.id, status: 'SENT' }, disposalNoticeDue: null });
  });

  it('видалення внесеного помилково транспорту', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const extra = await post('hr', vto('/vehicles'), { type: 'Причіп', brand: 'Помилковий' });
    expect(extra.status).toBe(201);
    expect(
      (
        await http()
          .delete(vto(`/vehicles/${extra.body.id}`))
          .set('Cookie', cookies['hr'])
      ).status,
    ).toBe(204);
    expect((await get('hr', vto('/vehicles'))).body.map((v: { id: string }) => v.id)).toEqual([vehicleId]);
  });
});
