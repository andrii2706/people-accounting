/** Route metadata keys of the auth decorators. */
export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const ALLOW_PENDING_PASSWORD = 'allowPendingPassword';
export const ALLOW_VENDOR = 'allowVendor';
export const ALLOW_UNASSIGNED = 'allowUnassigned';
export const ALLOW_PENDING_TERMS = 'allowPendingTerms';
export const ALLOW_UNPAID = 'allowUnpaid';
export const ALLOW_ACCOUNTANT = 'allowAccountant';
/** The sign-in service of the whole domain: any account, whatever applications it has. */
export const IDENTITY_ROUTE = 'identityRoute';

/** A support access of the main administrator reads only: these methods. */
export const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];
export const SUPPORT_READ_ONLY = 'Сервісний доступ — лише перегляд';

/** Error code that makes the frontend open the change-password page. */
export const PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED';
/** Error code: the accountant opened something other than the payments / the requisites of his legal entity. */
export const PAYMENTS_ONLY = 'PAYMENTS_ONLY';
export const PAYMENTS_ONLY_MESSAGE = 'Бухгалтер має доступ лише до оплати та загальних реквізитів юрособи';
/** Error code: the account is not bound to a legal entity yet (the director adds his legal entity first). */
export const NO_LEGAL_ENTITY = 'NO_LEGAL_ENTITY';

/**
 * A password one person types for another (the administrator → the user): printable Latin characters without
 * spaces. A Cyrillic «а/о/с/е/і/р/х» looks the same as the Latin one in the letter but is another character,
 * and a space at the end is invisible — the user would type a different password and never get in.
 */
export const HANDED_OVER_PASSWORD = /^[\x21-\x7E]+$/;
export const HANDED_OVER_PASSWORD_PROBLEM = 'лише латинські літери, цифри й символи, без пробілів';

/**
 * Sign-ins per minute from one address. A whole office often goes out through one address, and successful
 * sign-ins count too — 5 locked out colleagues who had done nothing wrong. Guessing the password of one account
 * is stopped by the account lockout (MAX_FAILED_LOGINS failures → LOCKOUT_MINUTES).
 */
export const LOGIN_ATTEMPTS_PER_MINUTE = 20;

/** Two-step sign-in: a code from an authenticator app (TOTP, RFC 6238). */
export const MFA_DIGITS = 6;
export const MFA_PERIOD_SECONDS = 30;
/** ±1 step (±30 s): the clock of the phone may be a little off. */
export const MFA_WINDOW_STEPS = 1;
/** 160 bits, as RFC 4226 recommends. */
export const MFA_SECRET_BYTES = 20;
/** Recovery codes: 8 characters without the look-alikes 0/O and 1/I — 32 characters, 40 bits each. */
export const MFA_RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const MFA_RECOVERY_CODES = 10;
/** The step between the password and the code: how long it waits for the code. */
export const MFA_TICKET_MINUTES = 5;
/** Wrong codes in a row → the account is locked like after wrong passwords (the password is already known!). */
export const MFA_MAX_FAILED_CODES = 5;
/** Code attempts per minute from one address (an office behind one address; guessing is stopped by the lockout). */
export const MFA_ATTEMPTS_PER_MINUTE = 20;
/** What the ticket of the second step says it is: a session never carries it. */
export const MFA_TICKET_TYPE = 'mfa';
