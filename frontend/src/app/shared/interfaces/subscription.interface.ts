import type { SignDocument, WidgetConfig } from './auth.interface';
type IsoDate = string;

/** MONTHLY / YEARLY — a fixed price; ENTERPRISE — long-term cooperation on individual terms. */
export type PlanCode = 'MONTHLY' | 'YEARLY' | 'ENTERPRISE';

/** NONE — no plan chosen yet; TRIAL — the free period; ACTIVE — paid; EXPIRED — neither paid nor in trial. */
export type SubscriptionState = 'NONE' | 'TRIAL' | 'ACTIVE' | 'EXPIRED';

/** What the guard lets through: OK; PLAN_REQUIRED — choose a plan first; EXPIRED — only the payment page. */
export type SubscriptionGate = 'OK' | 'PLAN_REQUIRED' | 'EXPIRED';

export type InvoiceStatus = 'ISSUED' | 'PAID' | 'CANCELLED';

/** The terms a subscription is judged by. */
export interface SubscriptionTerms {
  trialUntil: IsoDate;
  paidUntil: IsoDate | null;
}

/** A plan as the client sees it. */
export interface PlanOffer {
  plan: PlanCode;
  label: string;
  /** UAH, the amount to pay (with VAT, if the vendor pays it); null — on request (Enterprise). */
  price: number | null;
  period: string;
  description: string;
}

/** Requisites of the seller (ТОВ «ПАВ ІТ») — entered by the vendor, printed on the invoices and the agreement. */
export interface SellerDetails {
  name: string;
  code: string;
  ipn: string;
  address: string;
  iban: string;
  bank: string;
  phone: string;
  email: string;
  taxNote: string;
  vatPayer: boolean;
  signerName: string;
  signerPosition: string;
}

/** Requisites of the buyer printed on an invoice (a snapshot of the legal entity). */
export interface BuyerDetails {
  name: string;
  code: string;
  address: string;
  phone: string;
}

/** Settings of the vendor: prices, the seller, the terms. */
export interface BillingSettingsView {
  seller: SellerDetails;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  enterpriseText: string;
  serviceName: string;
  invoicePrefix: string;
  dueDays: number;
  trialDays: number;
  /** «Пошта для підписаних договорів», comma-separated; empty — the active vendor accounts get the letters. */
  contractsEmails: string;
  /** All the requisites an invoice needs are filled. */
  ready: boolean;
}

export interface InvoiceView {
  id: string;
  number: string;
  plan: PlanCode;
  periodFrom: IsoDate;
  periodTo: IsoDate;
  issuedAt: IsoDate;
  dueDate: IsoDate;
  total: number;
  vatAmount: number;
  status: InvoiceStatus;
  paidAt: IsoDate | null;
  /** Not paid and its term is over. */
  overdue: boolean;
  /** bank — the payment came in the statement of the bank; manual — marked by the vendor. */
  paidHow: 'bank' | 'manual' | null;
  /** Last sent by mail (ISO). */
  sentAt: string | null;
  legalEntityId: string | null;
  buyerName: string;
}

/**
 * The payment of the legal entity in one word: PAID — paid, nothing waits; PENDING — an invoice waits, in its term;
 * OVERDUE — an invoice past its term or the access closed; NONE — nothing to pay yet.
 */
export type PaymentStatus = 'PAID' | 'PENDING' | 'OVERDUE' | 'NONE';

/** A payment order of the legal entity («платіжка») from the bank statement, tied to its invoice. */
export interface PaymentView {
  id: string;
  bookedOn: IsoDate;
  amount: number;
  /** The number of the payment order in the bank; '' — the bank did not give it. */
  docNumber: string;
  purpose: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  source: 'api' | 'file';
}

/** GET /subscription/invoices/:id — one invoice to print / save as PDF, with the payments that paid it. */
export interface InvoiceDetail extends InvoiceView {
  description: string;
  net: number;
  /** The total in words, as on the .docx. */
  totalInWords: string;
  seller: SellerDetails;
  buyer: BuyerDetails;
  payments: PaymentView[];
}

/** GET /subscription — what the client sees on the payment page. */
export interface SubscriptionView {
  /** The legal entity works by subscription (signed up himself); false — the old flow, nothing to pay here. */
  required: boolean;
  state: SubscriptionState;
  plan: PlanCode | null;
  trialUntil: IsoDate | null;
  paidUntil: IsoDate | null;
  /** Days of access left (trial or paid); null — no term. */
  daysLeft: number | null;
  enterpriseRequestedAt: string | null;
  plans: PlanOffer[];
  invoices: InvoiceView[];
  /** The user may choose a plan and issue invoices (the director / the entity administrator). */
  canManage: boolean;
  /** The user sees the invoices and the payment orders (the heads, the accountant); false — only the state (HR). */
  canSeePayments: boolean;
  paymentStatus: PaymentStatus;
  /** The payment orders matched to the invoices of the legal entity, the newest first. */
  payments: PaymentView[];
  /** The vendor has filled in the requisites — invoices can be issued. */
  sellerReady: boolean;
  /** The bank is read by itself twice a working day — a payment shows up without anybody. */
  bankAuto: boolean;
}

/** A subscription in the vendor's list. */
export interface VendorSubscriptionRow {
  id: string;
  legalEntityId: string | null;
  entityName: string;
  entityCode: string;
  ownerName: string;
  ownerEmail: string;
  plan: PlanCode;
  state: SubscriptionState;
  trialUntil: IsoDate;
  paidUntil: IsoDate | null;
  enterpriseRequestedAt: string | null;
  enterpriseNote: string;
  unpaidInvoices: number;
  createdAt: string;
  /** The legal entity pays in the module now (turned off — the row stays for its invoices). */
  billingRequired: boolean;
}

/** A legal entity for the vendor's switch «оплата в модулі». */
export interface VendorEntityRow {
  id: string;
  name: string;
  code: string;
  billingRequired: boolean;
}

/** The agreement shown before work starts. */
export interface TermsDocument {
  version: string;
  title: string;
  intro: string;
  sections: TermsSection[];
  seller: SellerDetails;
}

export interface TermsSection {
  title: string;
  paragraphs: string[];
}

/** The vendor's invoice by hand. */
export interface VendorInvoiceRequest {
  months: number;
  total: number;
  description: string;
}

/** The plans page: the subscription and the choice of the user. */
export interface PlanChoice {
  plan: PlanCode;
  note: string;
}

/** The vendor's page: all subscriptions and the latest invoices. */
export interface VendorBillingData {
  subscriptions: VendorSubscriptionRow[];
  invoices: InvoiceView[];
  entities: VendorEntityRow[];
  contracts: VendorContractsView;
  /** The service contracts (DRAFT ones are offered to continue). */
  serviceContracts: ServiceContractView[];
}

/** The vendor's settings form: empty price — the plan is not offered. */
export interface PricingForm {
  seller: SellerDetails;
  monthlyPrice: string;
  yearlyPrice: string;
  enterpriseText: string;
  serviceName: string;
  invoicePrefix: string;
  dueDays: number;
  trialDays: number;
  contractsEmails: string;
}

/** The offer acceptance document to sign with the head's KEP. */
export interface OfferDocument extends SignDocument {
  id: string;
}

/** Where the legal entity of the user stands with the offer. */
export interface OfferStatus {
  version: string;
  required: boolean;
  signed: boolean;
  signedAt: string | null;
  signerName: string;
  headName: string;
  entityName: string;
  canSign: boolean;
  /** An acceptance document is formed and waits for the signature — shown again after a reload. */
  openDocument: boolean;
  widget: WidgetConfig;
}

/** Route data of the offer page. */
export interface OfferPageData {
  terms: TermsDocument;
  status: OfferStatus;
}

export type BankTxStatus = 'MATCHED' | 'UNMATCHED' | 'IGNORED';

/** One payment of the statement of the bank. */
export interface BankTxView {
  id: string;
  bookedOn: string;
  amount: number;
  payerName: string;
  payerCode: string;
  purpose: string;
  status: BankTxStatus;
  note: string;
  invoiceNumber: string | null;
  legalEntityId: string | null;
  companyName: string | null;
  source: 'api' | 'file';
}

/** One reading of the bank (scheduled, started by hand, a file). */
export interface BankRunView {
  slot: string;
  fromDay: string;
  toDay: string;
  source: 'api' | 'file';
  startedAt: string;
  finishedAt: string | null;
  read: number;
  added: number;
  matched: number;
  unmatched: number;
  renewed: number;
  error: string;
}

/** GET api/billing/vendor/bank. */
export interface BankStatusView {
  connected: boolean;
  provider: string;
  schedule: string;
  runs: BankRunView[];
  unmatched: BankTxView[];
}

/** How the vendor ties a payment: to an open invoice, or to a company for some months. */
export interface BankLinkForm {
  invoiceId?: string;
  legalEntityId?: string;
  months?: number;
}

/** A line above the pages: where the payment stands, when it needs attention. */
export interface BillingNotice {
  tone: 'warning' | 'danger' | 'info';
  text: string;
  /** The heads see a button to the page «Оплата». */
  action: string;
}

/** A manual invoice of the main vendor. */
export interface VendorInvoiceForm {
  months: number;
  total: number;
  description: string;
}

/** The letter with a signed contract: PENDING — waits (mail off, a retry); SENT — accepted by SMTP; FAILED — gave up. */
export type ContractMailStatus = 'PENDING' | 'SENT' | 'FAILED';

export interface VendorContractMail {
  status: ContractMailStatus;
  attempts: number;
  sentAt: string | null;
  lastError: string;
}

/** «Підписані договори (оферта)»: the latest signed offer of one legal entity and its letter to the vendor. */
/** What a letter to the vendor carries: the sign-up statement, the offer acceptance or the service contract. */
export type ContractMailKind = 'SIGNUP' | 'OFFER' | 'CONTRACT';

/** A bilateral service contract: DRAFT — the PDF is there, not both signatures yet; SIGNED — both are. */
export type ServiceContractStatus = 'DRAFT' | 'SIGNED';

/** Whose signature of a service contract: the customer's head or the vendor. */
export type ServiceContractParty = 'customer' | 'vendor';

/** «Додати договір»: a service contract and how far it is signed. */
export interface ServiceContractView {
  id: string;
  legalEntityId: string;
  entityName: string;
  edrpou: string;
  /** Who must sign for the customer, per the legal entity card. */
  headName: string;
  number: string;
  date: string;
  status: ServiceContractStatus;
  customerSigned: boolean;
  vendorSigned: boolean;
  customerSignerName: string;
  vendorSignerName: string;
  signedAt: string | null;
}

/** One signed document of a legal entity; a legal entity with no signed offer has an OFFER row with no sourceId. */
export interface VendorContractRow {
  kind: ContractMailKind;
  /** The signed document; null — the offer is not signed yet. */
  sourceId: string | null;
  legalEntityId: string;
  entityName: string;
  edrpou: string;
  /** OFFER: the version · SIGNUP: '' · CONTRACT: the number. */
  label: string;
  signedAt: string | null;
  signerName: string;
  /** The latest letter of that document; null — none queued. */
  mail: VendorContractMail | null;
}

export interface VendorContractsView {
  rows: VendorContractRow[];
  /** No «Пошта для підписаних договорів» and no active vendor account — the letters wait. */
  noRecipients: boolean;
  /** SMTP_URL / MAIL_FROM set: otherwise every letter waits. */
  mailConfigured: boolean;
  failed: number;
  pending: number;
}
