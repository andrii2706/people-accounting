import type { KeyObject } from 'node:crypto';
import type { UserRole } from './auth.interface.js';
export interface AppEnv {
  nodeEnv: string;
  isProduction: boolean;
  /**
   * The payment closes the module (the plan, the paid period, a debt). Always in production (and on Cloud Run);
   * locally off — everything is open for testing (ENFORCE_PAYMENT=true turns it on to test the closing).
   */
  enforcePayment: boolean;
  /**
   * The bank of the seller whose statement is read twice a working day (BANK_PROVIDER); '' — not connected (the
   * vendor uploads a statement file). dir — locally only: the statement files of BANK_DIR.
   */
  bankProvider: string;
  bankDir: string;
  /** The readings run by a timer of this process, or by POST api/internal/bank/tick (Cloud Scheduler). */
  bankTick: 'interval' | 'external';
  /** The token of the external tick (the header X-Bank-Token). */
  bankTickToken: string;
  port: number;
  databaseUrl: string;
  dbMigrationsRun: boolean;
  dbLogging: boolean;
  /** Connections to PostgreSQL this process may hold at once (DB_POOL_MAX). */
  dbPoolMax: number;

  jwtSecret: string;
  /**
   * The ES256 key that signs the sessions shared by all applications of the domain (SESSION_SIGNING_KEY);
   * null — HS256 with JWT_SECRET as before (only this application can check the session).
   */
  sessionSigningKey: KeyObject | null;
  /** The id of the key in JWKS (derived from the public key). */
  sessionKeyId: string;
  cookieName: string;
  cookieSecure: boolean;
  /** The session ends after N minutes of inactivity. */
  sessionIdleMinutes: number;
  /** Absolute session lifetime, even if the user is active. */
  sessionMaxHours: number;
  maxFailedLogins: number;
  lockoutMinutes: number;

  /** Allowed Origins for state-changing requests (CSRF protection). Empty — same-origin only. */
  appOrigins: string[];
  /** CORS is enabled only for local development; in production the frontend and API share one origin via the proxy. */
  corsOrigins: string[];
  /** How many proxies in front of the API to trust when determining the client IP. */
  trustProxyHops: number;
  swagger: boolean;

  /** 32 bytes for AES-256-GCM (encryption of sensitive fields). */
  dataKey: Buffer;
  /** Separate key for the "blind index" (search by RNOKPP without decryption). */
  blindIndexKey: Buffer;

  storageDriver: 'local' | 'gcs';
  storageLocalDir: string;
  storageBucket: string;

  /** Qualified e-signature: IIT eusign.js library script (own copy, e.g. /iit/eusign.js). Empty — .p7s upload only. */
  signWidgetScriptUrl: string;
  /** Qualified e-signature: URL of the IIT widget opened in a frame (e.g. https://eu.iit.com.ua/sign-widget/v20240301/). */
  signWidgetFrameUrl: string;
  /** Official signature verification service shown to the user. */
  signVerifyUrl: string;

  adminEmail?: string;
  adminPassword?: string;
  adminName: string;

  /** SMTP for e-mail reminders, e.g. smtps://user:app-password@smtp.gmail.com:465. Empty — e-mail is off. */
  smtpUrl: string;
  /** Sender: «Військовий облік <hr@company.ua>». */
  mailFrom: string;
  /** Mailbox for the letters with a temporary password (falls back to smtpUrl / mailFrom). */
  accessSmtpUrl: string;
  accessMailFrom: string;
  /** How long a temporary password is valid, hours. */
  temporaryPasswordHours: number;
  /** How long a password of the roles below is valid, days (0 — forever). */
  passwordMaxAgeDays: number;
  passwordExpiryRoles: UserRole[];
  /** A letter «your password expires» this many days before. */
  passwordReminderDays: number;
  /** A link to set a new password is valid this many hours. */
  passwordLinkHours: number;
  /** Public address of the app for links in e-mails. */
  appUrl: string;
  /** Where the daily job looks for the presidential decrees on mobilization. */
  decreeSourceUrl: string;
  /** The fallback: the list of presidential decrees (president.gov.ua); empty — off. */
  decreeFallbackUrl: string;
  /** Self sign-up of directors (SELF_SIGNUP_ENABLED). */
  selfSignupEnabled: boolean;
  /** Own databases of the legal entities may be in private networks / on localhost (development). */
  allowPrivateDbHosts: boolean;
  /** How a qualified e-signature is checked for the sign-up and the offer ('' — not configured). */
  kepVerifier: KepVerifierKind;
  /** KEP_VERIFIER=dstu: where the list of qualified providers' certificates is taken (czo.gov.ua). */
  kepCaUrl: string;
  /** …and the copy bundled into the image by the deploy, used when czo.gov.ua does not answer. */
  kepCaFile: string;
  /** Certificate status (OCSP): strict — no answer means no; lax — only «revoked» refuses. */
  kepOcsp: KepOcspMode;
  /** Who must sign the offer once KEP is on: every legal entity or only the self-registered ones. */
  offerRequiredFor: OfferScope;
  /** ЄДР lookup URL with {code}; empty — lookup off. */
  companyRegistryUrl: string;
  /** The roles that sign in with a code from an authenticator app after the password (MFA_REQUIRED_ROLES). */
  mfaRequiredRoles: UserRole[];
  /** The name the app shows next to the codes. */
  mfaIssuer: string;
  /** The cookie that tells a known browser from a new one. */
  deviceCookieName: string;
  /** Downloaded files per account: per hour and per day (0 — no limit). */
  exportLimitPerHour: number;
  exportLimitPerDay: number;
  /** Employee cards opened by one account within an hour before the administrators get a letter (0 — off). */
  massViewPerHour: number;
  /** More addresses for the security letters (besides the administrators). */
  securityAlertEmails: string[];
  /** The Android app in Google Play (TWA): its package name, for /.well-known/assetlinks.json ('' — no app). */
  androidPackageName: string;
  /** SHA-256 fingerprints of its signing certificates (AA:BB:…, upper case); empty — no app. */
  androidCertSha256: string[];
  /** Full years after the dismissal when the card is anonymised by the daily job (0 — off, the default). */
  retentionDismissedYears: number;
}

export type KepVerifierKind = 'dstu' | 'basic' | '';
export type KepOcspMode = 'strict' | 'lax';
export type OfferScope = 'all' | 'self';
