import type { UserRole } from '../shared/interfaces/auth.interface.js';
import type { KepLevel } from '../shared/interfaces/kep.interface.js';
import type { ContractMailKind, PlanCode, SellerDetails } from '../shared/interfaces/subscription.interface.js';

/** The only row of `billing_settings`. */
export const BILLING_SETTINGS_ID = 1;

/** The kinds of signed documents mailed to the vendor (for `ParseEnumPipe`). */
export const CONTRACT_MAIL_KIND = { OFFER: 'OFFER', SIGNUP: 'SIGNUP', CONTRACT: 'CONTRACT' } as const;

/** The subject of the letter with a signed document. */
export const CONTRACT_MAIL_SUBJECTS: Record<ContractMailKind, (name: string, edrpou: string, label: string) => string> =
  {
    SIGNUP: (name, edrpou) => `Заява про реєстрацію: ${name}, ЄДРПОУ ${edrpou}`,
    OFFER: (name, edrpou) => `Акцепт оферти: ${name}, ЄДРПОУ ${edrpou}`,
    CONTRACT: (name, edrpou, number) => `Договір про надання послуг № ${number}: ${name}, ЄДРПОУ ${edrpou}`,
  };

/** The first line of the letter: what was signed. */
export const CONTRACT_MAIL_TITLES: Record<ContractMailKind, string> = {
  SIGNUP: 'Керівник юридичної особи підписав заяву про реєстрацію в застосунку кваліфікованим електронним підписом.',
  OFFER: 'Клієнт підписав Договір публічної оферти кваліфікованим електронним підписом керівника.',
  CONTRACT: 'Сторони підписали Договір про надання послуг кваліфікованими електронними підписами.',
};

/** Where «Надіслати ще раз» / «Завантажити» are written in the audit log. */
export const CONTRACT_MAIL_AUDIT_ENTITY: Record<ContractMailKind, string> = {
  SIGNUP: 'signup',
  OFFER: 'offer-signature',
  CONTRACT: 'service-contract',
};

/** A letter with a signed contract: after so many refused tries it is FAILED (and the alert goes once). */
export const CONTRACT_MAIL_MAX_ATTEMPTS = 10;

/** Letters with signed contracts one daily run sends at most — the backfill must not flood the mailbox. */
export const CONTRACT_MAIL_BATCH = 20;

/** «Пошта для підписаних договорів» — at most so many addresses. */
export const CONTRACT_MAIL_MAX_ADDRESSES = 5;

export const KEP_LEVEL_LABELS: Record<KepLevel, string> = {
  QUALIFIED: 'кваліфікований (ланцюжок сертифікатів до КНЕДП перевірено)',
  // KEP_VERIFIER=basic — local development only, refused in production
  BASIC: 'базова перевірка без ланцюжка сертифікатів (тестовий режим)',
};

export const PLAN_CODES: PlanCode[] = ['MONTHLY', 'YEARLY', 'ENTERPRISE'];

export const PLAN_LABELS: Record<PlanCode, string> = {
  MONTHLY: 'Місячний',
  YEARLY: 'Річний',
  ENTERPRISE: 'Enterprise',
};

/** Months paid by one invoice of the plan (Enterprise — set on the invoice). */
export const PLAN_MONTHS: Record<Exclude<PlanCode, 'ENTERPRISE'>, number> = { MONTHLY: 1, YEARLY: 12 };

export const PLAN_PERIODS: Record<PlanCode, string> = {
  MONTHLY: 'за місяць',
  YEARLY: 'за рік',
  ENTERPRISE: 'індивідуально',
};

export const PLAN_DESCRIPTIONS: Record<PlanCode, string> = {
  MONTHLY: 'Повний доступ, оплата щомісяця. Можна перейти на річний у будь-який час.',
  YEARLY: 'Повний доступ на 12 місяців однією оплатою — вигідніше за помісячну.',
  ENTERPRISE:
    'Довготривала співпраця: індивідуальні умови, кілька юросіб, підключення власної бази даних. ' +
    'Залиште заявку — ми зв’яжемося й погодимо умови.',
};

/** Who chooses the plan and issues invoices of his legal entity. */
export const SUBSCRIPTION_MANAGERS: UserRole[] = ['ENTITY_ADMIN', 'DIRECTOR'];

/**
 * Who sees the invoices and the payment orders of his legal entity and downloads the invoices: its heads and its
 * accountant (read-only: the plan and new invoices stay with the heads). HR sees only the state of the access.
 */
export const PAYMENT_VIEWERS: UserRole[] = [...SUBSCRIPTION_MANAGERS, 'ACCOUNTANT'];

/** Who gets the letters about the invoices of the legal entity (issued, the next period, paid): the payers. */
export const BILLING_RECIPIENTS: UserRole[] = PAYMENT_VIEWERS;

/** The payment orders shown on the payment page at most (the newest). */
export const PAYMENTS_SHOWN = 100;

export const DEFAULT_TRIAL_DAYS = 14;
export const DEFAULT_DUE_DAYS = 5;
export const DEFAULT_INVOICE_PREFIX = 'ВО';
export const DEFAULT_SERVICE_NAME = 'Послуги з надання доступу до програмного забезпечення «Військовий облік»';

/** VAT rate when the vendor pays VAT, %. */
export const VAT_RATE = 20;

/** Upper bound of a price / an invoice amount, UAH. */
export const MAX_PRICE = 10_000_000;

/** Error codes the frontend reacts to (redirects to the right page). */
export const TERMS_REQUIRED = 'TERMS_REQUIRED';
export const PLAN_REQUIRED = 'PLAN_REQUIRED';
export const SUBSCRIPTION_EXPIRED = 'SUBSCRIPTION_EXPIRED';

/** How long the guard keeps the access of a legal entity in memory, ms. */
export const GATE_CACHE_MS = 60_000;

export const EMPTY_SELLER: SellerDetails = {
  name: '',
  code: '',
  ipn: '',
  address: '',
  iban: '',
  bank: '',
  phone: '',
  email: '',
  taxNote: '',
  vatPayer: false,
  signerName: '',
  signerPosition: '',
};

/** Without these the invoice cannot be paid. */
export const REQUIRED_SELLER_FIELDS: (keyof SellerDetails)[] = ['name', 'code', 'address', 'iban', 'bank'];

/** The pseudo-sender of the letter of a self sign-up. */
export const SIGNUP_ISSUER = { fullName: 'Самостійна реєстрація', email: '' };

// ── the bank ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** The hours (Kyiv) the statement is read on working days: 9 — the day before and the days off, 17 — today. */
export const BANK_HOURS: readonly number[] = [9, 17];
export const BANK_SCHEDULE_TEXT = 'пн–пт о 9:00 (вчорашні оплати та вихідні) і о 17:00 (сьогоднішні), Київ';
/** The morning reading never goes further back than this (a long pause of the module). */
export const BANK_MAX_BACK_DAYS = 10;
/** The timer of one instance checks the clock this often, ms. */
export const BANK_TICK_MS = 60_000;
/**
 * The prefixes of the invoices of the same seller elsewhere (the portal, the other modules): a payment naming one of
 * them is not for this module, even when its payer pays here too.
 */
export const OTHER_INVOICE_PREFIXES: readonly string[] = ['ОП', 'ВО', 'КД', 'КП'];
/** Two amounts are the same within a kopeck. */
export const AMOUNT_TOLERANCE = 0.01;
/** A statement file of the vendor — at most. */
export const STATEMENT_MAX_BYTES = 5 * 1024 * 1024;

/** The PDF of a bilateral service contract — at most 10 MB. */
export const SERVICE_CONTRACT_MAX_BYTES = 10 * 1024 * 1024;

/** A detached KEP signature (.p7s with its certificates and timestamps) — far below 1 MB. */
export const SERVICE_CONTRACT_SIGNATURE_MAX_BYTES = 1024 * 1024;

/** The first bytes of every PDF file. */
export const PDF_MAGIC = '%PDF-';

/** The parties that sign a service contract (the route parameter). */
export const SERVICE_CONTRACT_PARTY = { customer: 'customer', vendor: 'vendor' } as const;
/** The invoice for the next period comes (and is sent) this many days before the paid one ends. */
export const RENEW_DAYS = 7;
