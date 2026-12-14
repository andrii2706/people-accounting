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
 * The accountant of a legal entity end to end, on the whole application and a real database: he sees the payments
 * (the plan, the invoices, the payment orders) and the general requisites of his legal entity — and gets 403 on the
 * employees, the reports, the lists, the letters and everything else about people. The director sees the payments,
 * HR does not. Against a local Postgres only (TEST_PG), all people fictional; skipped when there is none.
 */
const BASE = process.env['TEST_PG'] ?? 'postgres://postgres:postgres@localhost:5432';
const DB = 'military_accountant_e2e';
const PASSWORD = 'Test-Oblik-2026!';
const ENTITY = 'a1111111-1111-4111-8111-111111111111';
const OTHER = 'b2222222-2222-4222-8222-222222222222';
const SUB = 'c3333333-3333-4333-8333-333333333333';
const INVOICE = 'd4444444-4444-4444-8444-444444444444';
const OTHER_INVOICE = 'e5555555-5555-4555-8555-555555555555';

describe('military-registry — the accountant: payments only, never people', () => {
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
    process.env['ENFORCE_PAYMENT'] = 'true';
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

    // two fictional companies: A pays in the module (paid this year), B is somebody else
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
      notifyEmails: 'reminders@example.com',
      billingRequired: true,
    });
    await ds
      .getRepository('LegalEntity')
      .save([entity(ENTITY, '40000001', 'Вигадана'), entity(OTHER, '40000002', 'Інша')]);
    const year = new Date().getFullYear();
    await ds.getRepository('Subscription').save({
      id: SUB,
      legalEntityId: ENTITY,
      ownerUserId: null,
      plan: 'YEARLY',
      trialUntil: `${year - 1}-01-14`,
      paidUntil: `${year + 1}-12-31`,
    });
    const invoice = (id: string, legalEntityId: string, sequence: number) => ({
      id,
      year,
      sequence,
      number: `ВО-${year}-${String(sequence).padStart(4, '0')}`,
      subscriptionId: legalEntityId === ENTITY ? SUB : null,
      legalEntityId,
      plan: 'YEARLY',
      periodFrom: `${year}-01-01`,
      periodTo: `${year + 1}-12-31`,
      description: 'Доступ до програмного забезпечення «Військовий облік»',
      net: 5000,
      vatAmount: 0,
      total: 5000,
      issuedAt: `${year}-01-02`,
      dueDate: `${year}-01-07`,
      status: 'PAID',
      paidAt: `${year}-01-05`,
      paidHow: 'bank',
      seller: {
        name: 'ФОП Вигаданий Постачальник',
        code: '1234567890',
        address: 'м. Тестове',
        iban: 'UA00',
        bank: 'Тест',
      },
      buyer: { name: 'ТОВ «Вигадана»', code: '40000001', address: 'м. Тестове', phone: '' },
    });
    await ds.getRepository('Invoice').save([invoice(INVOICE, ENTITY, 1), invoice(OTHER_INVOICE, OTHER, 2)]);
    await ds.getRepository('BankTransaction').save({
      fingerprint: 'e2e-1',
      bookedOn: `${year}-01-05`,
      amount: 5000,
      payerName: 'ТОВ «Вигадана»',
      payerCode: '40000001',
      payerIban: '',
      purpose: `Оплата за рахунком № ВО-${year}-0001`,
      docNumber: '715',
      source: 'api',
      status: 'MATCHED',
      invoiceId: INVOICE,
      legalEntityId: ENTITY,
      note: '',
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
        user('director@example.com', 'Іван ДИРЕКТОРСЬКИЙ', 'DIRECTOR', ENTITY),
        user('hr@example.com', 'Ольга ОБЛІКОВА', 'HR', ENTITY),
        user('accountant@example.com', 'Ганна БУХГАЛТЕРСЬКА', 'ACCOUNTANT', ENTITY),
      ]);
    for (const who of ['director', 'hr', 'accountant']) cookies[who] = await signIn(`${who}@example.com`);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('the accountant: 403 PAYMENTS_ONLY on the employees, reports, lists, letters and the other data', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const closed = [
      '/api/employees',
      '/api/employees/changes/pending',
      // the rules of military registration, the copies of the military registration documents (п. 34, 37, 38)
      '/api/employees/rules.docx',
      `/api/employees/rules-sheet.docx?entity=${ENTITY}`,
      `/api/employees/case-inventory.docx?entity=${ENTITY}`,
      `/api/employees/${SUB}/files`,
      '/api/reports/dashboard',
      `/api/reports/lists?entity=${ENTITY}`,
      '/api/reports/extracts',
      '/api/reports/operational',
      '/api/reports/lists/snapshots',
      '/api/letters',
      '/api/change-notices',
      '/api/notifications/status',
      '/api/inbox',
      '/api/dictionaries',
      '/api/tck',
      '/api/legal-entities',
      `/api/legal-entities/${ENTITY}`,
      `/api/legal-entities/${ENTITY}/people`,
      `/api/legal-entities/${ENTITY}/quota`,
      `/api/legal-entities/${ENTITY}/list-settings`,
      '/api/users',
      '/api/security/events',
      '/api/auth/preferences',
    ];
    for (const path of closed) {
      const res = await get('accountant', path);
      expect(res.status, path).toBe(403);
      expect(res.body.code, path).toBe('PAYMENTS_ONLY');
    }
    // nor may he choose the plan or import anybody
    const plan = await http()
      .post('/api/subscription/plan')
      .set('Cookie', cookies['accountant'])
      .send({ plan: 'MONTHLY' });
    expect(plan.status).toBe(403);
    const imported = await http().post('/api/employees/import/preview').set('Cookie', cookies['accountant']).send({});
    expect(imported.status).toBe(403);
  });

  it('the accountant: 200 on the payments, the invoice (and its file), the requisites, his own profile', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const view = await get('accountant', '/api/subscription');
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ canSeePayments: true, canManage: false, paymentStatus: 'PAID', state: 'ACTIVE' });
    expect(view.body.invoices).toHaveLength(1);
    expect(view.body.payments).toEqual([expect.objectContaining({ amount: 5000, docNumber: '715' })]);

    const detail = await get('accountant', `/api/subscription/invoices/${INVOICE}`);
    expect(detail.status).toBe(200);
    expect(detail.body.payments).toHaveLength(1);
    expect((await get('accountant', `/api/subscription/invoices/${INVOICE}/docx`)).status).toBe(200);
    // an invoice of another company is «not found»
    expect((await get('accountant', `/api/subscription/invoices/${OTHER_INVOICE}`)).status).toBe(404);

    const info = await get('accountant', '/api/legal-entities/mine');
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ edrpou: '40000001', headName: 'Вигаданий Директор Тестович' });
    const text = JSON.stringify(info.body);
    for (const hidden of ['Відповідальна', '+380500000009', 'reminders@example.com', 'Інспектор']) {
      expect(text).not.toContain(hidden);
    }

    for (const path of [
      '/api/auth/me',
      '/api/auth/access',
      '/api/auth/mfa',
      '/api/billing/status',
      '/api/terms/status',
    ]) {
      expect((await get('accountant', path)).status, path).toBe(200);
    }
  });

  it('the director sees the payments; HR does not (only the state of the access)', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const director = await get('director', '/api/subscription');
    expect(director.body).toMatchObject({ canSeePayments: true, canManage: true });
    expect(director.body.payments).toHaveLength(1);
    expect((await get('director', `/api/subscription/invoices/${INVOICE}`)).status).toBe(200);
    expect((await get('director', '/api/employees')).status).toBe(200);

    const hr = await get('hr', '/api/subscription');
    expect(hr.status).toBe(200);
    expect(hr.body).toMatchObject({ canSeePayments: false, invoices: [], payments: [], state: 'ACTIVE' });
    expect((await get('hr', `/api/subscription/invoices/${INVOICE}`)).status).toBe(404);
    expect((await get('hr', `/api/subscription/invoices/${INVOICE}/docx`)).status).toBe(404);
    expect((await get('hr', '/api/employees')).status).toBe(200);
  });

  it('the director issues an accountant account (audited); HR cannot; the accountant issues nobody', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const body = {
      email: 'accountant2@example.com',
      fullName: 'Марія РАХУНКОВА',
      password: 'Tmp-Pass-2026x',
      role: 'ACCOUNTANT',
    };
    const created = await http().post('/api/users').set('Cookie', cookies['director']).send(body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ role: 'ACCOUNTANT', legalEntityId: ENTITY });
    const audit = (await ds.query(`SELECT diff FROM audit_log WHERE "entityId" = $1 AND action = 'CREATE'`, [
      created.body.id,
    ])) as { diff: Record<string, unknown> }[];
    expect(audit).toHaveLength(1);
    expect(audit[0].diff).toMatchObject({ role: [null, 'ACCOUNTANT'] });

    const byHr = await http()
      .post('/api/users')
      .set('Cookie', cookies['hr'])
      .send({ ...body, email: 'accountant3@example.com' });
    expect(byHr.status).toBe(403);
    const byAccountant = await http()
      .post('/api/users')
      .set('Cookie', cookies['accountant'])
      .send({ ...body, email: 'accountant4@example.com' });
    expect(byAccountant.status).toBe(403);
    const unknownRole = await http()
      .post('/api/users')
      .set('Cookie', cookies['director'])
      .send({ ...body, email: 'accountant5@example.com', role: 'BOOKKEEPER' });
    expect(unknownRole.status).toBe(400);
  });

  it('the paid term is over: the accountant still opens the payments and the requisites; HR — closed', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    await ds.getRepository('Subscription').update(SUB, { paidUntil: '2020-01-31' });
    // the gate keeps the state a minute in memory — fresh instances would see it at once
    const { SubscriptionGateService } = await import('./subscriptions/subscription-gate.service.js');
    app.get(SubscriptionGateService).forget(ENTITY);

    const view = await get('accountant', '/api/subscription');
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ state: 'EXPIRED', paymentStatus: 'OVERDUE' });
    expect((await get('accountant', '/api/legal-entities/mine')).status).toBe(200);
    const access = await get('accountant', '/api/auth/access');
    expect(access.body.modules[0]).toMatchObject({ state: 'payment', action: { path: '/oblik/account/subscription' } });
    // still nothing else
    expect((await get('accountant', '/api/employees')).body.code).toBe('PAYMENTS_ONLY');

    const hr = await get('hr', '/api/employees');
    expect(hr.status).toBe(403);
    expect(hr.body.code).toBe('SUBSCRIPTION_EXPIRED');
  });
});
