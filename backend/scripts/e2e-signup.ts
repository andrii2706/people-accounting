/**
 * LOCAL ONLY: the company sign-up end to end against the running local API — «Зареєструвати компанію» → the statement
 * signed with a test key → the account → the first sign-in (password + 2FA) → the offer signed → the plan → the invoice,
 * and every refusal (docs/KEP.md § «Локальна реєстрація компанії»). No real KEP, ЄДР or e-mail.
 *
 *   npm run fake:edr                                   (the repository root)
 *   npm run start:dev                                  (backend; .env: KEP_VERIFIER=basic,
 *                                                        COMPANY_REGISTRY_URL=http://localhost:3499/?egrpou={code})
 *   npm run e2e:signup                                 (backend)
 *
 * E2E_API_URL — the API (default http://localhost:<PORT>/api). The database is used only to clean up earlier runs and
 * to set things up (the password of the new account, an expired statement). Fictitious data only: the codes
 * 40000011–40000099 of the fake ЄДР, e-mails e2e+<run>@example.test. Prints ids, codes and statuses only — never a
 * password, a TOTP secret or a recovery code. Refuses to run in production or against a non-local database.
 */
import 'reflect-metadata';
import { execFile } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DataSource } from 'typeorm';
import { base32Decode, hotp, totpStep } from '../src/auth/utils/totp.utils.js';
import { MFA_RECOVERY_CODES } from '../src/common/constants/auth.constants.js';
import { passwordProblems } from '../src/common/utils/password-policy.utils.js';
import { loadEnv } from '../src/config/env.js';
import { documentFileType } from '../src/documents/utils/signed-document.utils.js';
import { buildDataSourceOptions } from '../src/database/data-source.js';
import type { AuthUser } from '../src/shared/interfaces/auth.interface.js';
import type { KepLevel } from '../src/shared/interfaces/kep.interface.js';
import type { SignupInfo, SignupStatement } from '../src/shared/interfaces/signup.interface.js';
import type {
  InvoiceView,
  OfferDocument,
  OfferStatus,
  SubscriptionView,
} from '../src/shared/interfaces/subscription.interface.js';
import type { LoginChallenge, TwoFactorEnabled, TwoFactorSetup } from '../src/platform/contracts/session.js';
import { SIGNUP_REJECTED } from '../src/signup/signup.constants.js';
import { TERMS_REQUIRED } from '../src/subscriptions/subscriptions.constants.js';
import { contractLetter } from '../src/subscriptions/utils/contract-mail.utils.js';
import {
  CONTRACT_LETTER_FORBIDDEN,
  E2E_CODES,
  E2E_TERMS_VERSION,
  EMAIL_TAKEN_TEXT,
  FAKE_EDR_PORT,
  LOCAL_HOSTS,
  OFFER_ACCEPTANCE_MARKER,
  PDF_MAGIC,
  REGISTRY_DOWN_TEXT,
  SIGNUP_APPROVED_TEXT,
  STATEMENT_MARKER,
  ZIP_MAGIC,
  e2eEmail,
} from './constants/e2e-signup.constants.js';
import type { DevProfile } from './interfaces/dev-kep.interface.js';
import type { ApiResponse, CaseOutcome, E2eConfig, SignedUpCompany } from './interfaces/e2e-signup.interface.js';
import { loadOrCreateProfile, signDetached } from './utils/dev-kep.utils.js';
import { cleanupE2eData, ensureSellerForRun, notLocalDatabase, one } from './utils/e2e-db.utils.js';
import { apiError, Browser, deleteUrl, getJson } from './utils/e2e-http.utils.js';

const BACKEND_DIR = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);

type ProfileName = 'demo' | 'personal' | 'other';

// ───────────── checks and the report ─────────────

class Report {
  readonly outcomes: CaseOutcome[] = [];

  async step(name: string, fn: () => Promise<void>): Promise<boolean> {
    const started = Date.now();
    try {
      await fn();
      this.outcomes.push({ name, result: 'passed', ms: Date.now() - started });
      console.log(`✔ ${name}`);
      return true;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.outcomes.push({ name, result: 'failed', ms: Date.now() - started, reason });
      console.log(`✘ ${name}: ${reason}`);
      return false;
    }
  }

  skip(name: string, reason: string) {
    this.outcomes.push({ name, result: 'skipped', ms: 0, reason });
    console.log(`– ${name}: пропущено (${reason})`);
  }

  get passed() {
    return this.outcomes.every((o) => o.result === 'passed');
  }

  print() {
    const width = Math.max(4, ...this.outcomes.map((o) => o.name.length));
    console.log(`\n${'case'.padEnd(width)} | result  | ms`);
    console.log(`${'-'.repeat(width)}-|---------|------`);
    for (const o of this.outcomes) console.log(`${o.name.padEnd(width)} | ${o.result.padEnd(7)} | ${o.ms}`);
    const failed = this.outcomes.filter((o) => o.result !== 'passed').length;
    console.log(`\n${this.outcomes.length - failed}/${this.outcomes.length} passed`);
  }
}

/** The steps of one flow: after the first failure the rest are skipped (they depend on it). */
class Flow {
  private broken: string | null = null;

  constructor(
    private readonly report: Report,
    private readonly label: string,
  ) {}

  get ok() {
    return this.broken === null;
  }

  async step(name: string, fn: () => Promise<void>) {
    const full = `${this.label} ${name}`;
    if (this.broken) {
      this.report.skip(full, `«${this.broken}» не пройшов`);
      return false;
    }
    const ok = await this.report.step(full, fn);
    if (!ok) this.broken = name;
    return ok;
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** «HTTP 403 SIGNUP_REJECTED — …» for a failed expectation (the error body holds no secrets). */
function describeResponse(res: ApiResponse) {
  const { code, message } = apiError(res);
  return `HTTP ${res.status}${code ? ` ${code}` : ''}${message ? ` — ${message.slice(0, 160)}` : ''}`;
}

function expectStatus(res: ApiResponse, status: number, what: string) {
  check(res.status === status, `${what}: очікувано ${status}, отримано ${describeResponse(res)}`);
}

// ───────────── the context ─────────────

interface Context {
  cfg: E2eConfig;
  db: DataSource;
  report: Report;
  profiles: Record<ProfileName, DevProfile>;
  newBrowser(): Browser;
  storageDir: string | null;
  mailConfigured: boolean;
}

/** Fails with the list of what is missing; returns the checked settings. */
async function preflight(): Promise<E2eConfig> {
  const problems: string[] = [];
  const env = loadEnv();
  if (process.env.NODE_ENV === 'production' || env.isProduction) problems.push('NODE_ENV=production — лише локально');
  const dbProblem = notLocalDatabase(
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/military',
  );
  if (dbProblem) problems.push(dbProblem);
  if ((process.env.KEP_VERIFIER ?? '').trim().toLowerCase() !== 'basic') {
    problems.push('KEP_VERIFIER=basic у backend/.env (тестові ключі; лише локально)');
  }

  const template = process.env.COMPANY_REGISTRY_URL ?? '';
  let registryUrl: URL | null = null;
  try {
    registryUrl = new URL(template.replace('{code}', E2E_CODES.head));
  } catch {
    registryUrl = null;
  }
  const registryLocal =
    !!registryUrl && LOCAL_HOSTS.includes(registryUrl.hostname) && Number(registryUrl.port) === FAKE_EDR_PORT;
  if (!registryLocal) {
    problems.push(
      `COMPANY_REGISTRY_URL=http://localhost:${FAKE_EDR_PORT}/?egrpou={code} у backend/.env (імітація ЄДР)`,
    );
  }

  const apiUrl = new URL(process.env.E2E_API_URL ?? `http://localhost:${env.port}/api`);
  if (!LOCAL_HOSTS.includes(apiUrl.hostname)) problems.push(`E2E_API_URL веде на ${apiUrl.hostname} — лише localhost`);

  if (registryUrl && registryLocal) {
    const fake = await getJson(new URL(`http://127.0.0.1:${FAKE_EDR_PORT}/?egrpou=${E2E_CODES.head}`)).catch(
      () => null,
    );
    const director = (fake?.json as { director?: string } | null)?.director;
    if (fake?.status !== 200 || !director)
      problems.push(`імітація ЄДР не відповідає — npm run fake:edr (корінь репозиторію)`);
  }
  if (!problems.length) {
    const probe = await new Browser(apiUrl, null).get('/auth/register').catch((err: Error) => err);
    if (probe instanceof Error)
      problems.push(`API не відповідає на ${apiUrl.href} — npm run start:dev (${probe.message})`);
    else if (probe.status !== 200) problems.push(`API: GET /auth/register → ${describeResponse(probe)}`);
  }
  if (problems.length) {
    console.error('Не можу запустити e2e:signup:');
    for (const p of problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  return {
    apiUrl,
    registryUrl: registryUrl as URL,
    fakeEdrUrl: new URL(`http://127.0.0.1:${FAKE_EDR_PORT}/`),
    loopbackPrefix: await loopbackPrefix(apiUrl),
    runId: String(Date.now()),
  };
}

/**
 * The sign-up allows 5 requests per 10 minutes per address (the throttler of the API, untouched). Each simulated
 * browser takes its own address «127.a.b.N» — what distinct people would be — so one run (and the next one) fits.
 * Where only 127.0.0.1 is bound (macOS without aliases) everything goes from it and the later cases may get 429.
 */
async function loopbackPrefix(apiUrl: URL): Promise<string | null> {
  const prefix = `127.${randomInt(1, 255)}.${randomInt(0, 256)}`;
  const probe = await new Browser(apiUrl, `${prefix}.254`).get('/auth/register').catch(() => null);
  if (probe?.status === 200) return prefix;
  console.warn(
    'Увага: окремі loopback-адреси недоступні — усі запити з однієї адреси; реєстрація дозволяє 5 спроб за 10 хв, ' +
      'тож частина випадків отримає 429. Запустіть ще раз через 10 хв.',
  );
  return null;
}

// ───────────── the documents (PDF) ─────────────

function isPdf(bytes: Buffer) {
  return bytes.subarray(0, PDF_MAGIC.length).toString('latin1') === PDF_MAGIC;
}

/**
 * The text of a PDF offered for signing (its words are glyphs inside: the bytes are not searchable), with the
 * whitespace collapsed — a long name wraps onto the next line of the page.
 */
async function pdfText(bytes: Buffer): Promise<string> {
  const { extractText } = await import('unpdf');
  return (await extractText(new Uint8Array(bytes), { mergePages: true })).text.replace(/\s+/g, ' ');
}

// ───────────── the sign-up calls ─────────────

async function createStatement(b: Browser, edrpou: string, email: string, extra: Record<string, unknown> = {}) {
  const res = await b.post<SignupStatement>('/auth/register/statement', { edrpou, email, consent: true, ...extra });
  expectStatus(res, 201, 'POST /auth/register/statement');
  check(res.json?.id && res.json.content, 'у відповіді немає id або content');
  return { id: res.json.id, fileName: res.json.fileName, bytes: Buffer.from(res.json.content, 'base64') };
}

async function sendStatementSignature(b: Browser, id: string, document: Buffer, profile: DevProfile) {
  const signature = await signDetached(new Uint8Array(document), profile);
  return b.post<{ message: string }>(`/auth/register/${id}/sign`, { signature: signature.toString('base64') });
}

interface RequestRow {
  status: string;
  reason: string | null;
  signerName: string;
  signerEdrpou: string;
  kepLevel: KepLevel | null;
  registryHeadName: string;
  signatureKey: string | null;
  legalEntityId: string | null;
  userId: string | null;
}

const requestRow = (ctx: Context, id: string) =>
  one<RequestRow>(
    ctx.db,
    `SELECT "status", "reason", "signerName", "signerEdrpou", "kepLevel", "registryHeadName", "signatureKey",
            "legalEntityId", "userId"
     FROM "signup_requests" WHERE "id" = $1`,
    [id],
  );

const entityCount = async (ctx: Context, edrpou: string) =>
  Number(
    (await one<{ n: string }>(ctx.db, `SELECT COUNT(*) AS n FROM "legal_entities" WHERE "edrpou" = $1`, [edrpou]))?.n,
  );

/** The codes the fake ЄДР was asked since the start. */
async function registryLookups(ctx: Context): Promise<string[]> {
  const res = await getJson(new URL('/__lookups', ctx.cfg.fakeEdrUrl));
  return ((res.json as { code: string }[] | null) ?? []).map((l) => l.code);
}

// ───────────── the happy path ─────────────

interface EntityRow {
  id: string;
  fullName: string;
  shortName: string;
  headPosition: string;
  headName: string;
  billingRequired: boolean;
  headUserId: string | null;
}

interface HappyPathOptions {
  label: string;
  edrpou: string;
  profile: ProfileName;
  emailTag: string;
  /** A key that must NOT be able to sign the offer of this company. */
  intruder?: ProfileName;
}

async function happyPath(ctx: Context, opts: HappyPathOptions): Promise<SignedUpCompany | null> {
  const flow = new Flow(ctx.report, opts.label);
  const b = ctx.newBrowser();
  const profile = ctx.profiles[opts.profile];
  const email = e2eEmail(ctx.cfg.runId, opts.emailTag);
  let password = strongPassword(email);
  let requestId = '';
  let entity: EntityRow | null = null;
  let mfaSecret = '';
  let lastStep = 0;
  let offer: { id: string; bytes: Buffer } | null = null;

  await flow.step('1. GET /auth/register: реєстрацію відкрито', async () => {
    const res = await b.get<SignupInfo>('/auth/register');
    expectStatus(res, 200, 'GET /auth/register');
    // the answer does not state the verifier; KEP_VERIFIER=basic is checked before the run and proven at step 3
    check(res.json?.enabled === true, 'реєстрацію вимкнено — у API KEP_VERIFIER і COMPANY_REGISTRY_URL задано?');
  });

  let statement: Awaited<ReturnType<typeof createStatement>> | null = null;
  await flow.step('2. заява (PDF): ЗАЯВА, код, email; повторно — та сама', async () => {
    statement = await createStatement(b, opts.edrpou, email);
    requestId = statement.id;
    check(isPdf(statement.bytes), 'заява — не PDF');
    check(statement.fileName === `zayava-reiestratsiia-${opts.edrpou}.pdf`, `файл ${statement.fileName}`);
    const again = await createStatement(b, opts.edrpou, email);
    check(again.id === statement.id && again.bytes.equals(statement.bytes), 'повторний запит сформував нову заяву');
    const text = await pdfText(statement.bytes);
    check(text.includes(STATEMENT_MARKER), 'у заяві немає «ЗАЯВА»');
    check(text.includes(opts.edrpou), 'у заяві немає коду');
    check(text.includes(email), 'у заяві немає email');
  });

  await flow.step(`3. підпис заяви (${opts.profile}): підтверджено`, async () => {
    check(statement, 'немає заяви');
    await deleteUrl(new URL('/__lookups', ctx.cfg.fakeEdrUrl));
    const res = await sendStatementSignature(b, statement.id, statement.bytes, profile);
    expectStatus(res, 200, 'POST /auth/register/:id/sign');
    check(res.json?.message.includes(SIGNUP_APPROVED_TEXT), `інше повідомлення: ${res.json?.message ?? ''}`);
    // the API asked the fake register, not the real one
    check((await registryLookups(ctx)).includes(opts.edrpou), 'імітацію ЄДР не запитано — API працює з іншим ЄДР');
  });

  await flow.step('4. БД: юрособа, заява APPROVED, доказ збережено', async () => {
    const fake = (await getJson(new URL(`/?egrpou=${opts.edrpou}`, ctx.cfg.fakeEdrUrl))).json as { name: string };
    entity = await one<EntityRow>(
      ctx.db,
      `SELECT "id", "fullName", "shortName", "headPosition", "headName", "billingRequired", "headUserId"
       FROM "legal_entities" WHERE "edrpou" = $1`,
      [opts.edrpou],
    );
    const e = entity;
    check(e, `юрособи ${opts.edrpou} немає`);
    check(e.fullName === fake.name, `назва «${e.fullName}» не з ЄДР`);
    check(e.billingRequired === true, 'billingRequired не true');
    check(e.headUserId, 'headUserId не задано');
    const user = await one<{ email: string; role: string; legalEntityId: string }>(
      ctx.db,
      `SELECT "email", "role", "legalEntityId" FROM "users" WHERE "id" = $1`,
      [e.headUserId],
    );
    check(user?.email === email && user.role === 'DIRECTOR' && user.legalEntityId === e.id, 'обліковий запис не той');
    const r = await requestRow(ctx, requestId);
    check(r?.status === 'APPROVED', `заява ${r?.status ?? 'не знайдена'}`);
    check(r.legalEntityId === e.id && r.userId === e.headUserId, 'заява не пов’язана з юрособою');
    check(r.signerName === profile.identity.fullName, `підписант «${r.signerName}»`);
    check(r.signerEdrpou === profile.identity.edrpou, `код у сертифікаті «${r.signerEdrpou}»`);
    check(r.kepLevel === 'BASIC', `рівень ${r.kepLevel ?? '—'} (очікувано BASIC — тестовий ключ)`);
    check(r.registryHeadName, 'керівника за ЄДР не записано');
    check(r.signatureKey === `signups/${requestId}/statement.pdf.p7s`, `ключ доказу ${r.signatureKey ?? '—'}`);
    if (ctx.storageDir) {
      for (const key of [r.signatureKey, r.signatureKey.replace(/\.p7s$/, '')]) {
        check(existsSync(join(ctx.storageDir, key)), `файл ${key} не збережено`);
      }
    }
  });

  await flow.step('5. пароль нового облікового запису (password:reset)', async () => {
    check(!passwordProblems(password, email).length, 'згенерований пароль не відповідає правилам');
    const tsx = createRequire(import.meta.url).resolve('tsx/cli');
    try {
      // the script prints the password — its output stays here, never shown
      await run(process.execPath, [tsx, 'src/database/reset-password.ts', email, '--password', password], {
        cwd: BACKEND_DIR,
        env: process.env,
      });
    } catch (err) {
      throw new Error(`password:reset завершився з кодом ${(err as { code?: number }).code ?? '?'}`);
    }
  });

  await flow.step('6. перший вхід: пароль + налаштування 2FA', async () => {
    const login = await b.post<LoginChallenge>('/auth/login', { email, password });
    expectStatus(login, 200, 'POST /auth/login');
    check(login.json?.twoFactor === 'SETUP', `очікувано SETUP, отримано ${login.json?.twoFactor ?? 'сесію без 2FA'}`);
    const setup = await b.post<TwoFactorSetup>('/auth/login/setup', { ticket: login.json.ticket });
    expectStatus(setup, 200, 'POST /auth/login/setup');
    mfaSecret = setup.json?.secret ?? '';
    check(mfaSecret, 'немає секрету');
    const code = totp(mfaSecret, 0);
    lastStep = code.step;
    const enable = await b.post<TwoFactorEnabled<AuthUser>>('/auth/login/enable', {
      ticket: login.json.ticket,
      code: code.code,
    });
    expectStatus(enable, 200, 'POST /auth/login/enable');
    check(enable.json?.recoveryCodes.length === MFA_RECOVERY_CODES, 'кількість кодів відновлення');
    check(b.hasCookies(), 'сесійний cookie не видано');
    const me = await b.get<AuthUser>('/auth/me');
    expectStatus(me, 200, 'GET /auth/me');
    check(me.json?.email === email && me.json.role === 'DIRECTOR', 'GET /auth/me: не той користувач');
    // a temporary password must be changed first (not expected after password:reset, which clears it)
    if (me.json.mustChangePassword) {
      const next = strongPassword(email);
      const changed = await b.post('/auth/change-password', { currentPassword: password, newPassword: next });
      expectStatus(changed, 200, 'POST /auth/change-password');
      password = next;
    }
  });

  await flow.step('6b. повторний вхід: пароль + код', async () => {
    const out = await b.post('/auth/logout');
    expectStatus(out, 204, 'POST /auth/logout');
    const login = await b.post<LoginChallenge>('/auth/login', { email, password });
    expectStatus(login, 200, 'POST /auth/login');
    check(login.json?.twoFactor === 'CODE', `очікувано CODE, отримано ${login.json?.twoFactor ?? 'сесію'}`);
    const code = totp(mfaSecret, lastStep);
    lastStep = code.step;
    const res = await b.post<AuthUser>('/auth/login/code', { ticket: login.json.ticket, code: code.code });
    expectStatus(res, 200, 'POST /auth/login/code');
    expectStatus(await b.get('/auth/me'), 200, 'GET /auth/me');
  });

  await flow.step('7. оферта потрібна; модулі закрито (TERMS_REQUIRED)', async () => {
    const status = await b.get<OfferStatus>('/terms/status');
    expectStatus(status, 200, 'GET /terms/status');
    check(status.json?.required === true, 'оферта не обов’язкова');
    check(status.json.signed === false, 'оферту вже підписано');
    check(status.json.canSign === true, 'керівник не може підписати');
    check(status.json.version === E2E_TERMS_VERSION, `редакція ${status.json.version}`);
    const employees = await b.get('/employees');
    expectStatus(employees, 403, 'GET /employees до оферти');
    check(apiError(employees).code === TERMS_REQUIRED, `код ${apiError(employees).code || '—'}`);
  });

  await flow.step('8. документ оферти: редакція, акцепт, юрособа', async () => {
    check(entity, 'немає юрособи');
    const res = await b.post<OfferDocument>('/terms/document');
    expectStatus(res, 201, 'POST /terms/document');
    check(res.json?.id && res.json.content, 'немає id або content');
    const bytes = Buffer.from(res.json.content, 'base64');
    check(isPdf(bytes), 'документ — не PDF');
    offer = { id: res.json.id, bytes };
    check(res.json.fileName.endsWith(`${opts.edrpou}-${E2E_TERMS_VERSION}.pdf`), `файл ${res.json.fileName}`);
    // a reload of the page: the same open document, so the file downloaded before still matches
    const again = await b.post<OfferDocument>('/terms/document');
    check(
      again.json?.id === offer.id && Buffer.from(again.json.content, 'base64').equals(bytes),
      'повторний запит сформував новий документ',
    );
    const text = await pdfText(bytes);
    check(text.includes(E2E_TERMS_VERSION), 'немає редакції');
    check(text.includes(OFFER_ACCEPTANCE_MARKER), 'немає «ЗАЯВА ПРО ПРИЙНЯТТЯ (АКЦЕПТ)»');
    check(text.includes(entity.fullName), 'немає назви юрособи');
    check(text.includes(opts.edrpou), 'немає коду');
    check(text.includes(`${entity.headPosition} ${entity.headName}`.trim()), 'немає керівника');
  });

  if (opts.intruder) {
    const intruder = ctx.profiles[opts.intruder];
    await flow.step(`оферту підписує інший (${opts.intruder}): відмова`, async () => {
      check(offer, 'немає документа');
      const signature = await signDetached(new Uint8Array(offer.bytes), intruder);
      const res = await b.post(`/terms/document/${offer.id}/sign`, { signature: signature.toString('base64') });
      check(res.status === 400 || res.status === 403, `очікувано відмову, отримано ${describeResponse(res)}`);
      const status = await b.get<OfferStatus>('/terms/status');
      check(status.json?.signed === false, 'оферта підписана чужим ключем');
      const row = await one<{ status: string }>(ctx.db, `SELECT "status" FROM "offer_signatures" WHERE "id" = $1`, [
        offer.id,
      ]);
      check(row?.status === 'PENDING', `документ ${row?.status ?? '—'}`);
    });
  }

  await flow.step(`9. підпис оферти (${opts.profile}): модулі відкрито`, async () => {
    check(offer, 'немає документа');
    const signature = await signDetached(new Uint8Array(offer.bytes), profile);
    const res = await b.post<OfferStatus>(`/terms/document/${offer.id}/sign`, {
      signature: signature.toString('base64'),
    });
    expectStatus(res, 200, 'POST /terms/document/:id/sign');
    check(res.json?.signed === true, 'оферту не підписано');
    expectStatus(await b.get('/employees'), 200, 'GET /employees після оферти');
  });

  await flow.step('10. листи постачальнику (заява + оферта): у черзі, без службового тексту', async () => {
    check(offer && entity, 'немає оферти');
    const rows = (await ctx.db.query(
      `SELECT "kind", "sourceId", "status", "attempts" FROM "contract_mail_outbox"
        WHERE "legalEntityId" = $1 AND "requestedById" IS NULL ORDER BY "kind"`,
      [entity.id],
    )) as { kind: string; sourceId: string; status: string; attempts: number }[];
    const offerId = offer.id;
    const kinds = rows.map((r) => `${r.kind}:${r.sourceId === (r.kind === 'SIGNUP' ? requestId : offerId)}`);
    check(kinds.join(',') === 'OFFER:true,SIGNUP:true', `листи в черзі: ${kinds.join(', ') || '—'}`);
    for (const r of rows) {
      if (!ctx.mailConfigured) {
        // mail is off locally: the letter waits (PENDING, no attempt counted) for the daily job
        check(r.status === 'PENDING' && r.attempts === 0, `${r.kind}: ${r.status}, спроб ${r.attempts}`);
      } else {
        check(['PENDING', 'SENT'].includes(r.status), `${r.kind}: статус ${r.status}`);
      }
    }
    const signed = await one<{
      signedAt: Date;
      signerName: string;
      signerIssuer: string;
      kepLevel: KepLevel | null;
      termsVersion: string;
      signatureKey: string;
    }>(
      ctx.db,
      `SELECT "signedAt", "signerName", "signerIssuer", "kepLevel", "termsVersion", "signatureKey" FROM "offer_signatures" WHERE "id" = $1`,
      [offer.id],
    );
    check(signed?.signedAt, 'підпис оферти не записано');
    const letter = contractLetter({
      kind: 'OFFER',
      legalEntityId: entity.id,
      entityName: entity.shortName || entity.fullName,
      edrpou: opts.edrpou,
      label: signed.termsVersion,
      signedAt: signed.signedAt,
      signerName: signed.signerName,
      signerIssuer: signed.signerIssuer,
      kepLevel: signed.kepLevel,
      appUrl: loadEnv().appUrl,
      documentId: offer.id,
      ext: documentFileType(signed.signatureKey).ext,
    });
    const body = `${letter.subject}\n${letter.text}`;
    check(!CONTRACT_LETTER_FORBIDDEN.test(body), 'у листі службовий текст (коментар / опис / чек-лист)');
    check(!body.includes(profile.identity.drfo), 'у листі РНОКПП');
    check(body.includes(opts.edrpou), 'у листі немає коду');
  });

  await flow.step('11. тариф (місячний) → рахунок → .docx', async () => {
    const view = await b.get<SubscriptionView>('/subscription');
    expectStatus(view, 200, 'GET /subscription');
    check(view.json?.required === true && view.json.canManage, 'підписка не потрібна або керівник не керує');
    check(['NONE', 'TRIAL'].includes(view.json.state), `стан ${view.json.state}`);
    const monthly = view.json.plans.find((p) => p.plan === 'MONTHLY');
    check(monthly?.price, 'місячний тариф без ціни');
    const chosen = await b.post<SubscriptionView>('/subscription/plan', { plan: 'MONTHLY' });
    expectStatus(chosen, 200, 'POST /subscription/plan');
    check(
      chosen.json?.state === 'TRIAL' && chosen.json.trialUntil,
      `стан ${chosen.json?.state ?? '—'} (очікувано TRIAL)`,
    );
    const invoice = await b.post<InvoiceView>('/subscription/invoices');
    expectStatus(invoice, 201, 'POST /subscription/invoices');
    check(invoice.json?.id, 'немає рахунку');
    const docx = await b.get(`/subscription/invoices/${invoice.json.id}/docx`);
    expectStatus(docx, 200, 'GET /subscription/invoices/:id/docx');
    check(
      String(docx.headers['content-type']).includes('wordprocessingml'),
      `тип ${String(docx.headers['content-type'])}`,
    );
    check(docx.bytes.length > 0 && docx.bytes.subarray(0, 2).toString('latin1') === ZIP_MAGIC, 'порожній або не .docx');
  });

  const signedUp = entity as EntityRow | null;
  return flow.ok && signedUp ? { edrpou: opts.edrpou, email, legalEntityId: signedUp.id } : null;
}

/** The code of the authenticator app for a step newer than `after` (a code is accepted once, ±1 step). */
function totp(secret: string, after: number) {
  const step = Math.max(totpStep(), after + 1);
  return { code: hotp(base32Decode(secret), step), step };
}

function strongPassword(email: string) {
  for (;;) {
    const password = `E2e-${randomBytes(12).toString('base64url')}-${randomInt(10, 99)}`;
    if (!passwordProblems(password, email).length && /\d/.test(password)) return password;
  }
}

// ───────────── the refusals ─────────────

interface RefusalOptions {
  name: string;
  edrpou: string;
  profile: ProfileName;
  email?: string;
  status: number;
  /** SIGNUP_REJECTED with this reason on the request. */
  reason?: string;
  messageIncludes?: string;
  /** The status the request has afterwards. */
  requestStatus: string;
  /** The legal entity exists already (ENTITY_EXISTS) — there must still be exactly one. */
  entityExists?: boolean;
  statementExtra?: Record<string, unknown>;
  /** Called between the statement and the signature (e.g. the statement expires). */
  prepare?: (id: string) => Promise<void>;
  /** Sign these bytes instead of the statement. */
  signOther?: boolean;
  /** Sign again: the answer must be the same and the request still in `requestStatus`. */
  retry?: boolean;
}

async function refusal(ctx: Context, o: RefusalOptions) {
  await ctx.report.step(o.name, async () => {
    const b = ctx.newBrowser();
    const email = o.email ?? e2eEmail(ctx.cfg.runId, `r${randomInt(1000, 9999)}`);
    const statement = await createStatement(b, o.edrpou, email, o.statementExtra);
    if (o.prepare) await o.prepare(statement.id);
    const document = o.signOther ? Buffer.from('Інший документ, не заява', 'utf8') : statement.bytes;
    const attempts = o.retry ? 2 : 1;
    for (let i = 1; i <= attempts; i++) {
      const res = await sendStatementSignature(b, statement.id, document, ctx.profiles[o.profile]);
      const what = `спроба ${i}`;
      expectStatus(res, o.status, what);
      const { code, message } = apiError(res);
      if (o.reason) check(code === SIGNUP_REJECTED, `${what}: код ${code || '—'} замість ${SIGNUP_REJECTED}`);
      if (o.messageIncludes) check(message.includes(o.messageIncludes), `${what}: повідомлення «${message}»`);
      const row = await requestRow(ctx, statement.id);
      check(row?.status === o.requestStatus, `${what}: заява ${row?.status ?? '—'} замість ${o.requestStatus}`);
      if (o.reason) check(row.reason === o.reason, `${what}: причина ${row.reason ?? '—'} замість ${o.reason}`);
    }
    const entities = await entityCount(ctx, o.edrpou);
    check(entities === (o.entityExists ? 1 : 0), `юросіб з кодом ${o.edrpou}: ${entities}`);
    // a refused statement is never mailed to the vendor
    const letters = (await ctx.db.query(`SELECT 1 FROM "contract_mail_outbox" WHERE "sourceId" = $1`, [
      statement.id,
    ])) as unknown[];
    check(letters.length === 0, `відмовлену заяву поставлено в чергу листів (${letters.length})`);
  });
}

async function refusals(ctx: Context, first: SignedUpCompany | null) {
  const expire = async (id: string) => {
    await ctx.db.query(`UPDATE "signup_requests" SET "expiresAt" = now() - interval '1 minute' WHERE "id" = $1`, [id]);
  };
  // a personal key (no company code) — so the head check is reached instead of «another company's key»
  await refusal(ctx, {
    name: 'відмова: не керівник (40000033)',
    edrpou: E2E_CODES.otherHead,
    profile: 'personal',
    status: 403,
    reason: 'NOT_HEAD',
    requestStatus: 'REJECTED',
  });
  await refusal(ctx, {
    name: 'відмова: юрособа припинена (40000044)',
    edrpou: E2E_CODES.terminated,
    profile: 'personal',
    status: 403,
    reason: 'TERMINATED',
    requestStatus: 'REJECTED',
  });
  await refusal(ctx, {
    name: 'відмова: немає в ЄДР (40000099)',
    edrpou: E2E_CODES.notInRegistry,
    profile: 'personal',
    status: 403,
    reason: 'NOT_IN_REGISTRY',
    requestStatus: 'REJECTED',
  });
  await refusal(ctx, {
    name: 'ЄДР не відповідає (40000066): 503, заява чинна',
    edrpou: E2E_CODES.registryDown,
    profile: 'personal',
    status: 503,
    messageIncludes: REGISTRY_DOWN_TEXT,
    requestStatus: 'PENDING',
    retry: true,
  });
  await refusal(ctx, {
    name: 'відмова: ключ іншої компанії (40000022 ключем 40000077)',
    edrpou: E2E_CODES.headSecond,
    profile: 'other',
    status: 403,
    reason: 'CERT_EDRPOU_MISMATCH',
    requestStatus: 'REJECTED',
  });
  if (first) {
    await refusal(ctx, {
      name: 'відмова: юрособу вже зареєстровано (40000011)',
      edrpou: first.edrpou,
      profile: 'demo',
      status: 403,
      reason: 'ENTITY_EXISTS',
      requestStatus: 'REJECTED',
      entityExists: true,
    });
    await refusal(ctx, {
      name: 'email зайнятий (40000022): 400, юрособи немає',
      edrpou: E2E_CODES.headSecond,
      profile: 'personal',
      email: first.email,
      status: 400,
      messageIncludes: EMAIL_TAKEN_TEXT,
      requestStatus: 'PENDING',
    });
  } else {
    ctx.report.skip('відмова: юрособу вже зареєстровано (40000011)', 'основний сценарій не пройшов');
    ctx.report.skip('email зайнятий (40000022): 400, юрособи немає', 'основний сценарій не пройшов');
  }
  await refusal(ctx, {
    name: 'відмова: підписано інший документ',
    edrpou: E2E_CODES.headSecond,
    profile: 'personal',
    status: 403,
    reason: 'SIGNATURE_INVALID',
    requestStatus: 'REJECTED',
    signOther: true,
  });
  await refusal(ctx, {
    name: 'заява прострочена: 410',
    edrpou: E2E_CODES.headSecond,
    profile: 'personal',
    status: 410,
    requestStatus: 'EXPIRED',
    prepare: expire,
  });
  await refusal(ctx, {
    name: 'бот (поле website): 410, не схвалено',
    edrpou: E2E_CODES.headSecond,
    profile: 'personal',
    status: 410,
    requestStatus: 'EXPIRED',
    statementExtra: { website: 'x' },
  });
}

// ───────────── the run ─────────────

async function main() {
  const cfg = await preflight();
  const env = loadEnv();
  const db = new DataSource({ ...buildDataSourceOptions(), logging: false });
  await db.initialize();
  const report = new Report();
  let browsers = 0;
  try {
    console.log(`API ${cfg.apiUrl.href} · імітація ЄДР ${cfg.registryUrl.host} · запуск ${cfg.runId}\n`);
    const profiles = {
      demo: await loadOrCreateProfile('demo'),
      personal: await loadOrCreateProfile('personal'),
      other: await loadOrCreateProfile('other'),
    };
    const ctx: Context = {
      cfg,
      db,
      report,
      profiles,
      newBrowser: () =>
        new Browser(cfg.apiUrl, cfg.loopbackPrefix ? `${cfg.loopbackPrefix}.${(browsers++ % 250) + 1}` : null),
      storageDir: env.storageDriver === 'local' ? join(BACKEND_DIR, env.storageLocalDir) : null,
      mailConfigured: !!(env.smtpUrl && env.mailFrom),
    };

    const cleaned = await report.step('очищення попередніх запусків', async () => {
      const counts = await cleanupE2eData(db);
      const removed = Object.entries(counts).filter(([, n]) => n > 0);
      if (removed.length) console.log(`  вилучено: ${removed.map(([k, n]) => `${k} ${n}`).join(', ')}`);
    });
    if (!cleaned) return;

    const restoreSeller = await ensureSellerForRun(db);
    if (restoreSeller) console.log('  реквізити постачальника порожні — на час запуску тестові, потім повернуться');
    try {
      const first = await happyPath(ctx, {
        label: '[40000011]',
        edrpou: E2E_CODES.head,
        profile: 'demo',
        emailTag: 'a',
        intruder: 'other',
      });
      await refusals(ctx, first);
      await happyPath(ctx, { label: '[40000077]', edrpou: E2E_CODES.other, profile: 'other', emailTag: 'b' });
    } finally {
      if (restoreSeller) await restoreSeller();
    }
  } finally {
    await db.destroy();
    report.print();
    process.exitCode = report.passed ? 0 : 1;
  }
}

main().catch((err: unknown) => {
  console.error(`e2e:signup зупинився: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
