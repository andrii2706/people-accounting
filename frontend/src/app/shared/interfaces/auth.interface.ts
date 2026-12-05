/**
 * ADMIN — the main administrator: all legal entities. ENTITY_ADMIN — administrator of one legal entity.
 * DIRECTOR — the head of one legal entity (adds it himself). HR — responsible for the military registration.
 * ACCOUNTANT — the accountant of one legal entity: its payments and general requisites only, no employees.
 * VENDOR — the system's supplier: sees only the payment page.
 */
export type UserRole = 'ADMIN' | 'ENTITY_ADMIN' | 'DIRECTOR' | 'HR' | 'ACCOUNTANT' | 'VENDOR';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  /** The legal entity of the account — it sees only its data; null — the main administrator, or not assigned yet. */
  legalEntityId: string | null;
  /** Temporary password from an administrator — must be changed before working. */
  mustChangePassword: boolean;
  /** When the password stops working (HR / director — half a year after the change); null — never. */
  passwordExpiresAt?: string | null;
  /** ADMIN — created by an administrator; SELF — the director signed up himself. */
  signupSource?: SignupSource;
  /** The legal entity has accepted the current offer (the head's KEP); true when not required. */
  termsAccepted?: boolean;
  /** How the screen addresses the person, in the vocative: «п. Галино»; '' — without a name. */
  address?: string;
  /** The applications of the domain the account may open (oblik, kadry, docs). */
  modules?: string[];
  /** Came in from the portal (a ticket) or through the sign-in of this application — where «Вийти» leads. */
  via?: 'portal' | 'login';
  /**
   * A support access of the main administrator from the portal: the data of one company (legalEntityId), read-only,
   * until `until` (seconds), with the reason the company sees in its security journal; absent — none.
   */
  support?: { legalEntityId: string; reason: string; until: number } | null;
}

export type SignupSource = 'ADMIN' | 'SELF';

/** Step 1 of the sign-up: the code of the legal entity and the head's work e-mail. `website` is a trap for bots. */
export interface SignupStatementRequest {
  edrpou: string;
  email: string;
  consent: boolean;
  website: string;
}

/** The statement the head signs with KEP (the same shape as the offer document). */
export interface SignupStatement extends SignDocument {
  id: string;
  expiresAt: string;
}

/** A document offered for KEP signing: the exact bytes in base64. */
export interface SignDocument {
  fileName: string;
  content: string;
}

export type SignupStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export type SignupRejectReason =
  | 'SIGNATURE_INVALID'
  | 'CERT_EDRPOU_MISMATCH'
  | 'NOT_IN_REGISTRY'
  | 'TERMINATED'
  | 'NOT_HEAD'
  | 'ENTITY_EXISTS';

/** A row of «Реєстрації компаній» (the main administrator). */
export interface SignupRequestView {
  id: string;
  edrpou: string;
  email: string;
  status: SignupStatus;
  reason: SignupRejectReason | null;
  reasonText: string;
  signerName: string;
  signerDrfoMasked: string;
  signerEdrpou: string;
  signerIssuer: string;
  registryHeadName: string;
  kepLevel: KepLevel | null;
  ip: string;
  createdAt: string;
  completedAt: string | null;
  legalEntityId: string | null;
}

export type KepLevel = 'QUALIFIED' | 'BASIC';

/** The IIT widget settings (signing right on the page). */
export interface WidgetConfig {
  enabled: boolean;
  scriptUrl: string;
  frameUrl: string;
}

/** Account in the user list (administration). */
export interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  legalEntityId: string | null;
  isActive: boolean;
  /** Receives e-mail reminders. */
  notify?: boolean;
  mustChangePassword: boolean;
  /** Until when the temporary password from the administrator opens the account (null — not temporary). */
  temporaryPasswordExpiresAt?: string | null;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  /** When the code from the app was turned on; null — the password only (or not set up yet). */
  mfaEnabledAt?: string | null;
  passwordChangedAt: string | null;
  /** The applications of the domain the account may open (platform/contracts/apps). */
  modules?: string[];
}

/** GET /api/auth/session — null when not signed in. */
export interface SessionResponse {
  user: AuthUser | null;
}

/** Why and where to sign out. */
export interface LogoutOptions {
  /** «idle» — signed out after inactivity; «billing» — the module is closed for a debt (the login page says so). */
  reason?: 'idle' | 'billing';
  returnUrl?: string;
}

/** POST /api/users — a new account with a temporary password. */
export interface CreateUserRequest {
  email: string;
  fullName: string;
  password: string;
  role: UserRole;
  /** The main administrator chooses it; for the others it is their own. */
  legalEntityId?: string | null;
  /** The applications of the domain («Військовий облік» when none chosen). */
  modules?: string[];
}

/** PATCH /api/users/:id */
export interface UpdateUserRequest {
  isActive?: boolean;
  role?: UserRole;
  legalEntityId?: string | null;
  fullName?: string;
  /** The login e-mail (a typo or a new work address); the user's sessions end. */
  email?: string;
  notify?: boolean;
  /** The applications of the domain; a change ends the user's sessions (they are in the session token). */
  modules?: string[];
}

/** The inline editor «Модулі» of one account in the user list. */
export interface ModulesEditModel {
  id: string;
  modules: string[];
}

/** The inline form «Редагувати» in the user list. */
export interface UserEditModel {
  id: string;
  fullName: string;
  email: string;
}

/** POST /api/users/:id/reset-password */
export interface PasswordResetResult {
  temporaryPassword: string;
  /** The password was also e-mailed to the user (from the access mailbox). */
  mailSent: boolean;
  expiresAt: string;
}

/** A temporary password shown once to the administrator. */
export interface IssuedPassword {
  user: string;
  password: string;
  /** E-mailed to this address; empty — not sent (mail is not set), hand it over yourself. */
  mailedTo?: string;
  expiresAt?: string | null;
}

/** GET/PATCH /api/auth/preferences */
export interface UserPreferences {
  notify: boolean;
}

/** GET /api/auth/password-reset/:token — who the link from the letter is for. */
export interface PasswordLinkInfo {
  email: string;
  fullName: string;
  purpose: 'EXPIRING' | 'ADMIN_REQUEST';
  expiresAt: string;
}

/** The «new password» form opened from a letter. */
export interface NewPasswordForm {
  newPassword: string;
  confirmPassword: string;
}

/** POST /api/users/:id/password-change-request */
export interface PasswordChangeRequestResult {
  mailSent: boolean;
  email: string;
}

/** GET /api/auth/register — is the self sign-up on. */
export interface SignupInfo {
  enabled: boolean;
  widget: WidgetConfig;
}

/** A plain answer with a text for the user. */
export interface MessageResponse {
  message: string;
}

/** The second step of one's own account (Profile → «Вхід з кодом»). */
export interface MfaStatus {
  enabled: boolean;
  enabledAt: string | null;
  /** The role cannot sign in without it. */
  required: boolean;
  recoveryLeft: number;
}

/** The code is on / new recovery codes: shown once. */
export interface MfaCodesResult {
  recoveryCodes: string[];
  status: MfaStatus;
}

/** Where the sign-in page is: the password, the code, setting up the app, the recovery codes. */
export type LoginStep = 'password' | 'code' | 'setup' | 'codes';

/** Why the entrance from the portal was refused (?sso=… on the sign-in page; the same codes as the API). */
export type SsoFailure = 'off' | 'keys' | 'expired' | 'used' | 'invalid' | 'account' | 'support';
