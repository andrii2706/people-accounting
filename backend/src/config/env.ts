import { Logger } from '@nestjs/common';
import type { UserRole } from '../shared/interfaces/auth.interface.js';
/**
 * Configuration validated at startup. If something is missing the app does not start
 * and says clearly what to fix (instead of a stack trace from deep inside DI).
 */
import { createHash, createPrivateKey, createPublicKey, hkdfSync, type KeyObject } from 'node:crypto';
import type { AppEnv, KepOcspMode, KepVerifierKind, OfferScope } from '../shared/interfaces/config.interface.js';
import { KEP_CA_URL_DEFAULT } from '../kep/kep.constants.js';
import { DECREE_FALLBACK_URL_DEFAULT } from '../notifications/notifications.constants.js';
import { pinnedTicketKeys } from '../auth/utils/sso.utils.js';

const DEFAULT_DEV_ADMIN_PASSWORD = 'ChangeMe123!';
/** An Android application id: two or more segments, each starting with a letter. */
const ANDROID_PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
/** A certificate fingerprint as keytool / Play Console print it. */
const CERT_SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

function bool(v: string | undefined, fallback: boolean) {
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

function int(v: string | undefined, fallback: number) {
  const n = Number(v);
  return v === undefined || v === '' || Number.isNaN(n) ? fallback : n;
}

/** pg's own default: what a process opens at most when DB_POOL_MAX is not set (local, tests). */
export const DB_POOL_MAX_DEFAULT = 10;
const DB_POOL_MAX_LIMIT = 20;

/**
 * Connections to PostgreSQL one process may hold (DB_POOL_MAX). Cloud SQL `db-f1-micro` takes about 25
 * in all, so production sets it per process — the deploy workflow does (deploy-api.yml).
 * Also read by the TypeORM CLI (data-source.ts), which does not run the whole loadEnv().
 */
export function dbPoolMax(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return DB_POOL_MAX_DEFAULT;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > DB_POOL_MAX_LIMIT) {
    throw new Error(`DB_POOL_MAX — a whole number from 1 to ${DB_POOL_MAX_LIMIT} (connections per process)`);
  }
  return n;
}

function list(v: string | undefined) {
  return (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function decodeKey(name: string, v: string, problems: string[]): Buffer | null {
  try {
    const buf = Buffer.from(v, 'base64');
    if (buf.length !== 32) throw new Error();
    return buf;
  } catch {
    problems.push(
      `${name} must be 32 bytes in base64 (generate: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")`,
    );
    return null;
  }
}

let cached: AppEnv | null = null;

export function loadEnv(env: NodeJS.ProcessEnv = process.env): AppEnv {
  if (cached && env === process.env) return cached;
  const problems: string[] = [];
  const warnings: string[] = [];
  const nodeEnv = env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';

  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) problems.push('DATABASE_URL — the PostgreSQL connection string');
  let poolMax = DB_POOL_MAX_DEFAULT;
  try {
    poolMax = dbPoolMax(env.DB_POOL_MAX);
  } catch (err) {
    problems.push((err as Error).message);
  }

  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) problems.push('JWT_SECRET — a random string of at least 32 characters');

  // Encryption keys: in production — only explicitly set; in development — derived from JWT_SECRET (with a warning)
  let dataKey: Buffer | null = null;
  let blindIndexKey: Buffer | null = null;
  if (env.DATA_ENCRYPTION_KEY) dataKey = decodeKey('DATA_ENCRYPTION_KEY', env.DATA_ENCRYPTION_KEY, problems);
  if (env.BLIND_INDEX_KEY) blindIndexKey = decodeKey('BLIND_INDEX_KEY', env.BLIND_INDEX_KEY, problems);
  if (!dataKey || !blindIndexKey) {
    if (isProduction) {
      if (!env.DATA_ENCRYPTION_KEY) problems.push('DATA_ENCRYPTION_KEY — required in production');
      if (!env.BLIND_INDEX_KEY) problems.push('BLIND_INDEX_KEY — required in production');
    } else if (jwtSecret) {
      const seed = createHash('sha256').update(jwtSecret).digest();
      dataKey ??= Buffer.from(hkdfSync('sha256', seed, 'military-registry', 'data-encryption', 32));
      blindIndexKey ??= Buffer.from(hkdfSync('sha256', seed, 'military-registry', 'blind-index', 32));
      warnings.push(
        'DATA_ENCRYPTION_KEY / BLIND_INDEX_KEY are not set — keys derived from JWT_SECRET are used (development only!)',
      );
    }
  }

  // the shared session of the applications (portal, oblik, kadry, docs): an EC P-256 private key in PEM
  let sessionSigningKey: KeyObject | null = null;
  let sessionKeyId = '';
  if (env.SESSION_SIGNING_KEY) {
    try {
      const key = createPrivateKey(env.SESSION_SIGNING_KEY.replace(/\\n/g, '\n'));
      if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
        throw new Error('not P-256');
      }
      sessionSigningKey = key;
      const spki = createPublicKey(key).export({ type: 'spki', format: 'der' });
      sessionKeyId = createHash('sha256').update(spki).digest('base64url').slice(0, 16);
    } catch {
      problems.push(
        'SESSION_SIGNING_KEY — a private EC P-256 key in PEM (openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256)',
      );
    }
  }

  // the entrance from the portal: its ticket key is pinned here, a hacked portal cannot hand over a key of its own
  try {
    pinnedTicketKeys(env.PORTAL_TICKET_JWKS);
  } catch {
    problems.push(
      'PORTAL_TICKET_JWKS — {"keys":[…]} with a public EC P-256 key and its kid (npm run ticket:jwks in portal/api)',
    );
  }
  if (isProduction && !env.PORTAL_TICKET_JWKS && env.PORTAL_JWKS_URL) {
    problems.push(
      'PORTAL_TICKET_JWKS — in production the ticket key of the portal is pinned here (PORTAL_JWKS_URL is not used)',
    );
  }

  const cookieSecure = bool(env.COOKIE_SECURE, isProduction);
  const cookieName = env.COOKIE_NAME ?? (cookieSecure ? '__Host-mr_session' : 'mr_session');
  if (cookieName.startsWith('__Host-') && !cookieSecure)
    problems.push('COOKIE_NAME with the __Host- prefix needs COOKIE_SECURE=true');

  const storageDriver = (env.STORAGE_DRIVER ?? (isProduction ? 'gcs' : 'local')) as AppEnv['storageDriver'];
  if (!['local', 'gcs'].includes(storageDriver)) problems.push('STORAGE_DRIVER — local or gcs');
  if (storageDriver === 'gcs' && !env.STORAGE_BUCKET)
    problems.push('STORAGE_BUCKET — the Cloud Storage bucket of the signed documents');

  for (const key of ['SIGN_WIDGET_SCRIPT_URL', 'SIGN_WIDGET_FRAME_URL'] as const) {
    const v = env[key];
    if (v && !/^(https:\/\/|\/)/.test(v)) problems.push(`${key} — https://… або шлях від кореня сайту (/…)`);
  }
  if (!!env.SIGN_WIDGET_SCRIPT_URL !== !!env.SIGN_WIDGET_FRAME_URL) {
    problems.push('SIGN_WIDGET_SCRIPT_URL and SIGN_WIDGET_FRAME_URL are set together (or both empty)');
  }

  const androidPackageName = (env.ANDROID_PACKAGE_NAME ?? '').trim();
  const androidCertSha256 = list(env.ANDROID_CERT_SHA256).map((f) => f.toUpperCase());
  if (androidPackageName && !ANDROID_PACKAGE.test(androidPackageName)) {
    problems.push('ANDROID_PACKAGE_NAME — the application id of the Android app (ua.company.oblik)');
  }
  if (androidCertSha256.some((f) => !CERT_SHA256.test(f))) {
    problems.push('ANDROID_CERT_SHA256 — SHA-256 fingerprints AA:BB:…:FF (32 bytes), comma-separated');
  }
  if (!!androidPackageName !== androidCertSha256.length > 0) {
    problems.push('ANDROID_PACKAGE_NAME and ANDROID_CERT_SHA256 are set together (or both empty)');
  }

  if (isProduction) {
    if (!cookieSecure) problems.push('COOKIE_SECURE=true — required in production (HTTPS only)');
    if (env.ADMIN_PASSWORD === DEFAULT_DEV_ADMIN_PASSWORD)
      problems.push('ADMIN_PASSWORD — the default password cannot be used in production');
    if (list(env.CORS_ORIGIN).length)
      warnings.push('CORS_ORIGIN is set in production — usually not needed (the frontend goes through the proxy)');
  }

  if (problems.length) {
    const text = [
      '',
      'Invalid configuration. Check backend/.env (template: .env.example):',
      ...problems.map((p) => `  • ${p}`),
      '',
    ].join('\n');
    throw new Error(text);
  }
  // the statement of the bank of the seller: read by a timer of this process, or by Cloud Scheduler (external)
  const bankProvider = (env.BANK_PROVIDER ?? '').trim().toLowerCase();
  const bankTick = env.BANK_TICK === 'external' ? 'external' : 'interval';
  const bankTickToken = (env.BANK_TICK_TOKEN ?? '').trim();
  if (bankProvider === 'dir' && isProduction) throw new Error('BANK_PROVIDER=dir — for local testing only');
  if (bankTick === 'external' && bankTickToken.length < 32) {
    throw new Error('BANK_TICK_TOKEN — a random string of at least 32 characters (for BANK_TICK=external)');
  }
  // payments: always in production and on Cloud Run (K_SERVICE), whatever is set; locally only when asked
  const enforcePayment = isProduction || !!env.K_SERVICE || bool(env.ENFORCE_PAYMENT, nodeEnv === 'test');
  if (!enforcePayment)
    warnings.push('Payment is not enforced (local mode) — set ENFORCE_PAYMENT=true to test the closing');
  for (const w of warnings) Logger.warn(w, 'Config');

  const result: AppEnv = {
    nodeEnv,
    isProduction,
    enforcePayment,
    bankProvider,
    bankDir: isProduction ? '' : (env.BANK_DIR ?? '').trim() || 'storage/bank',
    bankTick,
    bankTickToken,
    port: int(env.PORT, 3000),
    databaseUrl,
    dbMigrationsRun: bool(env.DB_MIGRATIONS_RUN, !isProduction),
    dbLogging: bool(env.DB_LOGGING, false),
    dbPoolMax: poolMax,
    jwtSecret,
    sessionSigningKey,
    sessionKeyId,
    cookieName,
    cookieSecure,
    sessionIdleMinutes: int(env.SESSION_IDLE_MINUTES, 30),
    sessionMaxHours: int(env.SESSION_MAX_HOURS, 10),
    maxFailedLogins: int(env.MAX_FAILED_LOGINS, 5),
    lockoutMinutes: int(env.LOCKOUT_MINUTES, 15),
    appOrigins: list(env.APP_ORIGIN),
    corsOrigins: list(env.CORS_ORIGIN ?? (isProduction ? '' : 'http://localhost:4301')),
    trustProxyHops: int(env.TRUST_PROXY_HOPS, 0),
    swagger: bool(env.SWAGGER, !isProduction),
    dataKey: dataKey!,
    blindIndexKey: blindIndexKey!,
    storageDriver,
    storageLocalDir: env.STORAGE_LOCAL_DIR ?? 'storage/files',
    storageBucket: env.STORAGE_BUCKET ?? '',
    signWidgetScriptUrl: env.SIGN_WIDGET_SCRIPT_URL ?? '',
    signWidgetFrameUrl: env.SIGN_WIDGET_FRAME_URL ?? '',
    signVerifyUrl: env.SIGN_VERIFY_URL ?? 'https://czo.gov.ua/verify',
    adminEmail: env.ADMIN_EMAIL || undefined,
    adminPassword: env.ADMIN_PASSWORD || undefined,
    adminName: env.ADMIN_NAME ?? 'Адміністратор',
    smtpUrl: env.SMTP_URL ?? '',
    mailFrom: env.MAIL_FROM ?? '',
    // letters with a temporary password: a separate mailbox if set, otherwise the main one
    accessSmtpUrl: env.ACCESS_SMTP_URL || env.SMTP_URL || '',
    accessMailFrom: env.ACCESS_MAIL_FROM || env.MAIL_FROM || '',
    temporaryPasswordHours: int(env.TEMPORARY_PASSWORD_HOURS, 72),
    // passwords of those who keep the registration and of the directors are valid for half a year
    passwordMaxAgeDays: int(env.PASSWORD_MAX_AGE_DAYS, 180),
    passwordExpiryRoles: (env.PASSWORD_EXPIRY_ROLES
      ? list(env.PASSWORD_EXPIRY_ROLES)
      : ['HR', 'DIRECTOR']) as UserRole[],
    passwordReminderDays: int(env.PASSWORD_REMINDER_DAYS, 30),
    passwordLinkHours: int(env.PASSWORD_LINK_HOURS, 72),
    appUrl: env.APP_URL || list(env.APP_ORIGIN)[0] || 'http://localhost:4301',
    decreeSourceUrl: env.DECREE_SOURCE_URL || 'https://zakon.rada.gov.ua/laws/show/65/2022',
    decreeFallbackUrl: env.DECREE_FALLBACK_URL ?? DECREE_FALLBACK_URL_DEFAULT,
    // free ЄДР lookup by code ({code} is replaced); empty — the «Підтягнути з ЄДР» button is off
    companyRegistryUrl: env.COMPANY_REGISTRY_URL ?? 'https://adm.tools/action/gov/api/?egrpou={code}',
    // anyone may sign up as a director of his company (the old flow — accounts by the administrator — stays)
    selfSignupEnabled: bool(env.SELF_SIGNUP_ENABLED, true),
    // own databases of the legal entities: hosts of private networks / localhost only in development
    allowPrivateDbHosts: bool(env.ALLOW_PRIVATE_DB_HOSTS, !isProduction),
    // qualified e-signature check for the sign-up and the offer: 'dstu' — jkurwa (chain to the ЦЗО list, OCSP);
    // 'basic' — only the structure / hash / ECDSA, without the chain (development only); '' — off
    kepVerifier: kepVerifier(env.KEP_VERIFIER, isProduction),
    kepCaUrl: env.KEP_CA_URL || KEP_CA_URL_DEFAULT,
    kepCaFile: env.KEP_CA_FILE || 'kep/CACertificates.p7b',
    kepOcsp: oneOf<KepOcspMode>('KEP_OCSP', env.KEP_OCSP, ['strict', 'lax'], 'strict'),
    offerRequiredFor: oneOf<OfferScope>('OFFER_REQUIRED_FOR', env.OFFER_REQUIRED_FOR, ['all', 'self'], 'self'),
    // the code from an authenticator app after the password: for every role by default; «none» — off
    mfaRequiredRoles: mfaRoles(env.MFA_REQUIRED_ROLES),
    mfaIssuer: env.MFA_ISSUER || 'Військовий облік',
    deviceCookieName: cookieSecure ? '__Host-mr_device' : 'mr_device',
    // files one account may download; 0 — no limit
    exportLimitPerHour: int(env.EXPORT_LIMIT_PER_HOUR, 60),
    exportLimitPerDay: int(env.EXPORT_LIMIT_PER_DAY, 300),
    // so many employee cards opened within an hour — a letter to the administrators; 0 — off
    massViewPerHour: int(env.MASS_VIEW_ALERT_PER_HOUR, 200),
    securityAlertEmails: list(env.SECURITY_ALERT_EMAILS),
    // the Android app in Google Play (TWA): /.well-known/assetlinks.json, 404 while these are empty
    androidPackageName,
    androidCertSha256,
    // the cards of those dismissed more than so many full years ago are anonymised by the daily job; 0 — off
    // (the term is set by the lawyer, docs/SECURITY.md «Строки зберігання персональних даних»)
    retentionDismissedYears: Math.max(0, Math.floor(int(env.RETENTION_DISMISSED_YEARS, 0))),
  };
  if (env === process.env) cached = result;
  return result;
}

const ALL_ROLES: UserRole[] = ['ADMIN', 'ENTITY_ADMIN', 'DIRECTOR', 'HR', 'ACCOUNTANT', 'VENDOR'];

function mfaRoles(value: string | undefined): UserRole[] {
  const v = (value ?? '').trim();
  if (!v) return ALL_ROLES;
  if (v.toLowerCase() === 'none') return [];
  const roles = list(v).map((r) => r.toUpperCase());
  const wrong = roles.filter((r) => !ALL_ROLES.includes(r as UserRole));
  if (wrong.length)
    throw new Error(`MFA_REQUIRED_ROLES: unknown roles ${wrong.join(', ')} (${ALL_ROLES.join(', ')} or none)`);
  return roles as UserRole[];
}

function kepVerifier(value: string | undefined, isProduction: boolean): KepVerifierKind {
  const v = (value ?? '').trim().toLowerCase();
  if (v !== '' && v !== 'dstu' && v !== 'basic') throw new Error('KEP_VERIFIER: dstu, basic or empty');
  if (v === 'basic' && isProduction) {
    throw new Error('KEP_VERIFIER=basic does not check the certificate chain — only dstu in production');
  }
  return v as KepVerifierKind;
}

/** For ConfigModule.forRoot({ validate }) — fails with a clear message. */
export function validateEnv(raw: Record<string, unknown>) {
  loadEnv(raw as NodeJS.ProcessEnv);
  return raw;
}

function oneOf<T extends string>(name: string, value: string | undefined, allowed: readonly T[], fallback: T): T {
  const v = (value ?? '').trim().toLowerCase();
  if (!v) return fallback;
  if (!allowed.includes(v as T)) throw new Error(`${name}: ${allowed.join(' or ')}`);
  return v as T;
}
