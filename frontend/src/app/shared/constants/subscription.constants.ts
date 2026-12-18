import type { NavItem } from '../interfaces/ui.interface';
import type {
  SignupRejectReason,
  SignupStatementRequest,
  UserRole,
} from '../interfaces/auth.interface';
import type {
  ContractMailKind,
  ContractMailStatus,
  InvoiceStatus,
  PaymentStatus,
  PlanCode,
  SellerDetails,
  SubscriptionState,
} from '../interfaces/subscription.interface';

/** The static line at the bottom of every page. */
export const COPYRIGHT_TEXT = '© ТОВ «ПАВ ІТ», 2026';

/** Error codes of the server (AuthGuard) the app reacts to. */
export const TERMS_REQUIRED = 'TERMS_REQUIRED';
export const PLAN_REQUIRED = 'PLAN_REQUIRED';
export const SUBSCRIPTION_EXPIRED = 'SUBSCRIPTION_EXPIRED';

/** Who chooses the plan and pays — they see «Мої оплати» in the menu always. */
export const SUBSCRIPTION_MANAGER_ROLES: UserRole[] = ['ENTITY_ADMIN', 'DIRECTOR'];

/**
 * Who sees the invoices and the payment orders of the legal entity (the server checks the same): the heads and the
 * accountant. HR sees only whether the access is open — no «Мої оплати» in the menu.
 */
export const PAYMENT_VIEWER_ROLES: UserRole[] = [...SUBSCRIPTION_MANAGER_ROLES, 'ACCOUNTANT'];

/** The menu item and the title of the payment page. */
export const PAYMENTS_PAGE_TITLE = 'Мої оплати';

/** The sections of the accountant (tabs of the account area): he never opens the registration. */
export const ACCOUNTANT_NAV: NavItem[] = [
  { path: '/account/subscription', label: PAYMENTS_PAGE_TITLE, icon: 'file' },
  { path: '/account/entity', label: 'Юридична особа', icon: 'building' },
  { path: '/account/profile', label: 'Профіль', icon: 'user' },
  { path: '/account/accessibility', label: 'Доступність', icon: 'accessibility' },
];

/** The payment of the legal entity in one word (the badge at the top of «Мої оплати»). */
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PAID: 'оплачено',
  PENDING: 'очікує оплати',
  OVERDUE: 'прострочено',
  NONE: 'нічого сплачувати',
};

/** What the status means, under the badge. */
export const PAYMENT_STATUS_HINTS: Record<PaymentStatus, string> = {
  PAID: 'Доступ оплачено, рахунків до сплати немає.',
  PENDING: 'Є рахунок до сплати — строк оплати ще не минув.',
  OVERDUE: 'Строк оплати минув або доступ призупинено — оплатіть рахунок.',
  NONE: 'Рахунків до сплати немає.',
};

export const PLAN_LABELS: Record<PlanCode, string> = {
  MONTHLY: 'Місячний',
  YEARLY: 'Річний',
  ENTERPRISE: 'Enterprise',
};

export const SUBSCRIPTION_STATE_LABELS: Record<SubscriptionState, string> = {
  NONE: 'тариф не обрано',
  TRIAL: 'пробний період',
  ACTIVE: 'оплачено',
  EXPIRED: 'доступ призупинено',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  ISSUED: 'очікує оплати',
  PAID: 'оплачено',
  CANCELLED: 'скасовано',
};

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

/** How long the app keeps the subscription state between navigations, ms. */
export const SUBSCRIPTION_CACHE_MS = 60_000;

/** The sign-up was refused (the signer is not the head per the ЄДР / the signature is invalid). */
export const SIGNUP_REJECTED = 'SIGNUP_REJECTED';

/** A legal entity's code in the ЄДР — 8 digits. */
export const SIGNUP_EDRPOU_PATTERN = /^\d{8}$/;

export const EMPTY_SIGNUP_FORM: SignupStatementRequest = {
  edrpou: '',
  email: '',
  consent: false,
  website: '',
};

/** Why a sign-up was refused — the administrator's list. */
export const SIGNUP_REASON_LABELS: Record<SignupRejectReason, string> = {
  SIGNATURE_INVALID: 'Підпис недійсний',
  CERT_EDRPOU_MISMATCH: 'У сертифікаті інший код ЄДРПОУ',
  NOT_IN_REGISTRY: 'Код не знайдено в ЄДР',
  TERMINATED: 'Юрособа припинена за ЄДР',
  NOT_HEAD: 'Підписант — не керівник за ЄДР',
  ENTITY_EXISTS: 'Юрособа вже зареєстрована',
};

/** How a payment is found: shown on «Оплата» under the invoices. */
export const BANK_AUTO_TEXT =
  'Оплата зараховується сама: у робочі дні о 9:00 і 17:00 система перевіряє виписку банку. Оплата після 17:00 з’явиться наступного ранку.';
export const BANK_MANUAL_TEXT =
  'Доступ продовжується після надходження коштів — постачальник позначає оплату, зазвичай протягом робочого дня.';

/** «Підписки й рахунки» → «Підписані документи» → «Тип». */
export const CONTRACT_KIND_LABELS: Record<ContractMailKind, string> = {
  SIGNUP: 'Заява про реєстрацію',
  OFFER: 'Акцепт оферти',
  CONTRACT: 'Договір про надання послуг',
};

/** The fallback name of the .zip (the server's Content-Disposition names it the same way). */
export const CONTRACT_ZIP_PREFIX: Record<ContractMailKind, string> = {
  SIGNUP: 'zayava-reiestratsiia',
  OFFER: 'oferta',
  CONTRACT: 'dohovir',
};

/** The letter with a signed document to the vendor («Підписки й рахунки» → «Підписані документи»). */
export const CONTRACT_MAIL_LABELS: Record<ContractMailStatus, string> = {
  SENT: 'Надіслано на пошту',
  PENDING: 'Очікує надсилання',
  FAILED: 'Не вдалося надіслати',
};

export const CONTRACT_MAIL_TONES: Record<ContractMailStatus, string> = {
  SENT: 'bg-ok/10 text-ok',
  PENDING: 'bg-warning/10 text-warning',
  FAILED: 'bg-danger/10 text-danger',
};

/** «Додати договір»: the PDF limit of the server (SERVICE_CONTRACT_MAX_BYTES). */
export const SERVICE_CONTRACT_MAX_MB = 10;

/** The same words as the server's refusal of a non-PDF contract. */
export const CONTRACT_PDF_REFUSED = 'Договір приймаємо лише у PDF';

/** The backend gives up after so many refused tries (CONTRACT_MAIL_MAX_ATTEMPTS). */
export const CONTRACT_MAIL_MAX_ATTEMPTS = 10;
