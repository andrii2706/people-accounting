import type { KepLevel } from './kep.interface.js';
import type { IsoDate } from './common.interface.js';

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
  /** «Пошта для підписаних договорів», comma-separated; empty — the letters go to the active vendor accounts. */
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
 * Where the payment of the legal entity stands, in one word for the page: PAID — the access is paid and nothing waits;
 * PENDING — an invoice waits for the payment and its term is not over; OVERDUE — an invoice is past its term or the
 * access is closed for the payment; NONE — nothing to pay yet (the free period without an invoice, no plan).
 */
export type PaymentStatus = 'PAID' | 'PENDING' | 'OVERDUE' | 'NONE';

/**
 * A payment order of the legal entity («платіжка») the bank statement showed and the module tied to its invoice.
 * Only the matched ones of the own legal entity — never the payments of the others or the unrecognised ones.
 */
export interface PaymentView {
  id: string;
  bookedOn: IsoDate;
  amount: number;
  /** The number of the payment order in the bank; '' — the bank did not give it. */
  docNumber: string;
  /** The purpose of the payment as the payer wrote it. */
  purpose: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  /** api — read from the bank itself; file — a statement the vendor uploaded. */
  source: 'api' | 'file';
}

/** GET /subscription/invoices/:id — one invoice to print or save as PDF, with the payments that paid it. */
export interface InvoiceDetail extends InvoiceView {
  description: string;
  net: number;
  /** «П’ятсот гривень 00 копійок» — the total in words, as on the .docx. */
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
  /**
   * The user sees the invoices and the payments of his legal entity (the director, the entity administrator, the
   * accountant); false — only the state of the access (HR: «зверніться до керівника»), no invoices, no amounts.
   */
  canSeePayments: boolean;
  /** Paid / waits for the payment / overdue / nothing to pay yet. */
  paymentStatus: PaymentStatus;
  /** The payment orders of the legal entity matched to its invoices, the newest first (empty without the right). */
  payments: PaymentView[];
  /** The vendor has filled in the requisites — invoices can be issued. */
  sellerReady: boolean;
  /** The bank is read by itself (twice a working day) — the page says when a payment shows up. */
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
  /** The legal entity pays in the module now (the vendor may turn it off — the row stays for its invoices). */
  billingRequired: boolean;
}

/** A legal entity for the vendor's switch «оплата в модулі»: no people, only the requisites. */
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

export type OfferSignatureStatus = 'PENDING' | 'SIGNED';

/** The letter with a signed contract: PENDING — waits (mail off, a retry); SENT — accepted by SMTP; FAILED — gave up. */
export type ContractMailStatus = 'PENDING' | 'SENT' | 'FAILED';

/** What a letter to the vendor carries: the offer acceptance, the sign-up statement or the service contract. */
export type ContractMailKind = 'OFFER' | 'SIGNUP' | 'CONTRACT';

/** What a legal entity works on: the public offer (signed by its head) or a bilateral service contract. */
export type ContractBasis = 'OFFER' | 'CONTRACT';

/** A bilateral service contract: DRAFT — the PDF is uploaded, not both signatures yet; SIGNED — both are there. */
export type ServiceContractStatus = 'DRAFT' | 'SIGNED';

/** Whose signature of a service contract: the customer's head or the vendor. */
export type ServiceContractParty = 'customer' | 'vendor';

/** /vendor → «Договори»: a service contract and how far it is signed. */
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
  signedAt: Date | null;
}

/** A signed document as the letter to the vendor sees it — whatever its kind. */
export interface ContractSource {
  kind: ContractMailKind;
  id: string;
  legalEntityId: string;
  /** OFFER: the version of the offer · SIGNUP: '' · CONTRACT: the number of the contract. */
  label: string;
  signedAt: Date;
  signerName: string;
  signerIssuer: string;
  kepLevel: KepLevel | null;
  /** The stored document (`.pdf`, or `.txt` for one signed before PDF). */
  documentKey: string;
  /** Its detached signatures: one; a service contract — the customer's and the vendor's. */
  signatureKeys: string[];
}

/**
 * /vendor → «Підписки й рахунки» → «Підписані документи»: one signed document of a legal entity and its letter to
 * the vendor. A legal entity with no signed offer and no service contract has one OFFER row with `sourceId` null.
 */
export interface VendorContractRow {
  kind: ContractMailKind;
  /** The document (the offer signature, the sign-up request, the service contract); null — the offer not signed yet. */
  sourceId: string | null;
  legalEntityId: string;
  entityName: string;
  edrpou: string;
  /** OFFER: the version · SIGNUP: '' · CONTRACT: the number. */
  label: string;
  signedAt: Date | null;
  signerName: string;
  /** The latest letter of that document; null — none queued. */
  mail: VendorContractMail | null;
}

export interface VendorContractMail {
  status: ContractMailStatus;
  attempts: number;
  sentAt: Date | null;
  lastError: string;
}

export interface VendorContractsView {
  rows: VendorContractRow[];
  /** No «Пошта для підписаних договорів» and no active vendor account — the letters wait. */
  noRecipients: boolean;
  /** SMTP_URL / MAIL_FROM set: otherwise every letter waits. */
  mailConfigured: boolean;
  /** Letters that gave up after all the tries / still waiting. */
  failed: number;
  pending: number;
}

/** The acceptance document offered for signing. */
export interface OfferDocument {
  id: string;
  fileName: string;
  /** The exact bytes to sign, base64: the stored PDF (the UTF-8 text for a document formed before PDF). */
  content: string;
}

/** GET /terms/status — where the legal entity of the user stands with the offer. */
export interface OfferStatus {
  version: string;
  /** The offer must be signed (a KEP check is configured and the user works in a legal entity). */
  required: boolean;
  signed: boolean;
  signedAt: Date | null;
  signerName: string;
  /** The head per the legal entity card — who must sign. */
  headName: string;
  entityName: string;
  /** The user may form the document and upload the head's signature (the director, the entity admin). */
  canSign: boolean;
  /** An acceptance document is formed and waits for the signature — the page shows it again after a reload. */
  openDocument: boolean;
  /** The IIT widget (signing right on the page). */
  widget: { enabled: boolean; scriptUrl: string; frameUrl: string };
}

/** What the acceptance document is built from. */
export interface OfferDocumentInput {
  id: string;
  createdAt: Date;
  terms: Pick<TermsDocument, 'version' | 'title' | 'intro' | 'sections'>;
  entity: { fullName: string; edrpou: string; address: string; headPosition: string; headName: string };
}

/** MATCHED — paid an invoice; UNMATCHED — waits for the vendor; IGNORED — not a payment for this module. */
export type BankTxStatus = 'MATCHED' | 'UNMATCHED' | 'IGNORED';

/** One payment of a statement (the bank API or a file), as the matching sees it. */
export interface StatementRow {
  bookedOn: string;
  amount: number;
  payerName: string;
  payerCode: string;
  payerIban: string;
  recipientIban: string;
  recipientCode: string;
  purpose: string;
  docNumber: string;
}

/**
 * The API of the bank of the seller: the payments of its account for some days. The module reads it twice a working
 * day; a payment read again is not added twice (the fingerprint of the date, the amount, the payer and the purpose).
 */
export interface BankStatementSource {
  /** «ПриватБанк API» — shown to the vendor. */
  readonly name: string;
  fetch(fromDay: string, toDay: string): Promise<StatementRow[]>;
}

/** An open invoice as the matching sees it. */
export interface OpenInvoice {
  id: string;
  number: string;
  total: number;
  companyCode: string | null;
}

/** Which invoice a payment pays — or why none. */
export interface MatchResult {
  invoiceId: string | null;
  how?: 'number' | 'code-amount';
  note: string;
}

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
  /** The company the payer code names (a guess for the vendor). */
  companyName: string | null;
  source: 'api' | 'file';
}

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

/** GET /api/billing/vendor/bank — the reading of the bank. */
export interface BankStatusView {
  /** The bank of the seller is connected (BANK_PROVIDER and its keys) — the statement is read by itself. */
  connected: boolean;
  provider: string;
  /** «пн–пт 9:00 і 17:00 (Київ)». */
  schedule: string;
  runs: BankRunView[];
  unmatched: BankTxView[];
}

/** What a reading did. */
export interface ImportResult {
  read: number;
  /** Not to the account of the seller, or a payment for something else (the portal, another module). */
  skipped: number;
  added: number;
  duplicates: number;
  matched: number;
  unmatched: number;
}
