import type { ChangeType, ListGroup, Tck } from './dictionary.interface';
import type { PendingChange } from './employee.interface';
import type { VtoStatementSummary } from './vto.interface';

export type LetterType =
  | 'CHANGE_NOTICE'
  | 'LISTS'
  | 'OPERATIONAL_REPORT'
  | 'VTO_STATEMENT'
  | 'VTO_DISPOSAL_NOTICE'
  | 'OTHER';

/** DRAFT — in preparation; SENT — handed over to the TCK outside the system (Ukrposhta, by hand, document management system). */
export type LetterStatus = 'DRAFT' | 'SENT';

/**
 * How the letter was handed over: POST — Ukrposhta registered letter with an inventory (form 107);
 * HAND — by hand, the TCK stamps your copy; EDMS — document management system; EMAIL — e-mail with a KEP.
 */
export type SentMethod = 'POST' | 'HAND' | 'EDMS' | 'EMAIL';

/** How and when the letter reached the TCK — shown wherever the letter is referred to. */
export interface LetterDelivery {
  sentAt?: string | null;
  sentMethod?: SentMethod | null;
  /** Ukrposhta tracking number, EDMS registration number or the e-mail address. */
  sentTrack?: string;
  /** The incoming number the TCK registered it under (the stamp, the EDMS receipt). */
  receivedNumber?: string;
  receivedDate?: string | null;
  /** Files that prove it (only where the API counts them). */
  proofCount?: number;
}

/**
 * What is known of the hand-over: draft — not yet; sent — marked as handed over only; proof — a file proves
 * the sending; received — the TCK incoming number / date is entered.
 */
export type DeliveryState = 'draft' | 'sent' | 'proof' | 'received';

/** A letter as far as its delivery goes. */
export interface DeliveryInfo extends LetterDelivery {
  status: LetterStatus;
  external?: boolean;
}

/** A file proving the hand-over: a stamped copy, a post receipt, a delivery notice. */
export interface LetterProof {
  id: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedByName: string;
  createdAt: string;
}

export interface LetterRef extends LetterDelivery {
  id: string;
  number: string;
  date: string;
  status: LetterStatus;
  /** Entered by hand: sent before the system, there is no document. */
  external?: boolean;
}

export interface Letter extends LetterDelivery {
  id: string;
  year: number;
  sequence: number;
  number: string;
  date: string;
  type: LetterType;
  subject: string;
  employeeId: string | null;
  employee: { id: string; fullName: string } | null;
  tckId: string | null;
  tck: Tck | null;
  params: {
    reportDate?: string;
    groups?: ListGroup[] | null;
    employeeIds?: string[] | null;
    byTck?: boolean;
    /** «Відомість ВТО»: what the statement holds, without personal data. */
    vtoSummary?: VtoStatementSummary;
    /** «Повідомлення про відчуження»: the vehicles and the dates of disposal it reports (ids only). */
    vtoDisposalRefs?: { vehicleId: string; disposedAt: string }[];
    /** «Повідомлення про призначення» (Додаток 1): the appointments it reports (ids and counts only). */
    appointmentIds?: string[];
    appointmentSummary?: { count: number; appointed: number; dismissed: number };
  };
  status: LetterStatus;
  /** Entered by hand: a notice sent before the system, without a document. */
  external: boolean;
  legalEntityId: string | null;
  sentAt: string | null;
  /** The document is frozen for qualified e-signing. */
  frozen: boolean;
  documentSha256: string | null;
  createdAt: string;
}

/** A stored notice (Annex 4) inside a letter. */
export interface LetterNotice {
  id: string;
  letterId: string;
  /** Its place among the annexes of the letter (the notice has no number of its own). */
  sequence: number;
  employeeId: string | null;
  employeeName: string;
  changeType: ChangeType;
  typeLabel: string;
  effectiveDate: string;
  createdAt: string;
}

/** One item of the notice (Annex 4) as printed: «3. Військово-обліковий документ» — its value. */
export interface NoticeTextItem {
  label: string;
  value: string;
}

/** Notice with its letter — the history shown in the employee card. */
export interface EmployeeNotice extends LetterNotice {
  letter: LetterRef;
}

export interface LetterDetails extends Letter {
  /** With the items of each notice left empty (the TCK returns such notices) and its text as printed. */
  notices: (LetterNotice & { gaps?: string[]; items?: NoticeTextItem[] })[];
  changes: {
    id: string;
    type: ChangeType;
    newValue: string;
    effectiveDate: string;
    basis: string;
  }[];
  signatureCount: number;
  proofs: LetterProof[];
}

export interface PendingChangesGroup {
  employeeId: string;
  fullName: string;
  tckId: string | null;
  tckName: string;
  overdue: boolean;
  changes: PendingChange[];
}

/** One notice inside a combined letter (an appendix): hiring, a change of the data of a person, dismissal. */
export interface CombinedNotice {
  kind: 'HIRE' | 'DATA' | 'DISMISSAL';
  title: string;
  /** «Другий Т. Т.» */
  who: string;
}

/**
 * The combined letter to one TCK from one legal entity: everything pending for its employees,
 * one cover letter with the notices as appendices.
 */
export interface CombinedLetterGroup {
  key: string;
  tckId: string | null;
  tckName: string;
  tckNameGenitive: string;
  legalEntityId: string | null;
  legalEntityName: string;
  employees: PendingChangesGroup[];
  /** The changes that go into the letter (not taken off). */
  included: PendingChange[];
  notices: CombinedNotice[];
  earliestDeadline: string | null;
  overdue: boolean;
}

/** PATCH /api/letters/:id — editable requisites of a draft. */
export interface LetterUpdate {
  number?: string;
  date?: string;
  tckId?: string;
}

/** POST /api/letters/:id/mark-sent */
export interface MarkSentRequest {
  method: SentMethod;
  track?: string;
  /** The day it was handed over, when it is marked later. */
  sentDate?: string;
}

/** PATCH /api/letters/:id/delivery — details added later. */
export interface DeliveryUpdate {
  method?: SentMethod;
  track?: string;
  receivedNumber?: string;
  receivedDate?: string | null;
}

/** The delivery form on the letter page. */
export interface DeliveryForm {
  method: SentMethod | '';
  track: string;
  sentDate: string;
  receivedNumber: string;
  receivedDate: string;
}

/** What a way of handing over asks for and what proves it. */
export interface SentMethodMeta {
  /** The second line of the choice: what exactly is meant. */
  label: string;
  /** Short form for tables: «Укрпошта». */
  short: string;
  hint: string;
  /** Label of the tracking field; null — the way has no number of its own. */
  trackLabel: string | null;
  trackPlaceholder: string;
  /** What to attach as proof. */
  proofHint: string;
  /** Where the incoming number of the TCK comes from. */
  receivedHint: string;
}

/** POST /api/letters/report — a letter with the lists, an extract or the operational report. */
export interface ReportLetterRequest {
  type: 'LISTS' | 'OPERATIONAL_REPORT';
  reportDate: string;
  groups?: ListGroup[];
  employeeIds?: string[];
  tckId?: string;
  /** Extract about the people registered at `tckId`. */
  byTck?: boolean;
  legalEntityId?: string;
  /** Formed lists («Сформувати»): the letter prints exactly them. */
  snapshotId?: string;
}

/** POST /api/letters/external-notice — a notice sent to the TCK before the system. */
export interface ExternalNoticeRequest {
  employeeId: string;
  number: string;
  date: string;
  changeType: ExternalNoticeType;
  effectiveDate?: string;
  tckId?: string;
  description?: string;
  /** Pending changes this notice reported — they leave the queue. */
  changeIds?: string[];
}

export type ExternalNoticeType = 'HIRE' | 'POSITION' | 'DISMISSAL' | 'DATA';

/** «№ і дата повідомлення до ТЦК» typed in the card form for the hiring or the dismissal. */
export interface StaffNoticeDraft {
  number: string;
  date: string;
}

/** Form of an old notice in the employee card. */
export interface ExternalNoticeForm {
  number: string;
  date: string;
  changeType: ExternalNoticeType;
  effectiveDate: string;
  tckId: string;
  description: string;
}

/** A part of the reconciliation package: the cover letter, the inventory (form 107) or both. */
export type ReconciliationPart = 'cover' | 'inventory' | 'all';

/** «№ і дата» of a notice about one queued change that was sent outside the app. */
export interface NoticeRecordForm {
  number: string;
  date: string;
}

/**
 * One line of «Повідомлення до ТЦК про прийняття, переведення, звільнення» in the employee card: the event,
 * the notices that reported it (they go into column 18 of the lists and extracts) and the queued change.
 */
export interface StaffNoticeRow {
  key: string;
  type: 'HIRE' | 'POSITION' | 'DISMISSAL';
  title: string;
  /** The date of the event (hiring, transfer, dismissal). */
  date: string | null;
  /** «наказ № 12 від 01.03.2026 · інженер». */
  detail: string;
  notices: EmployeeNotice[];
  /** The change still waiting in the queue — entering the number takes it out. */
  pendingId: string | null;
  /** Its deadline is over. */
  overdue: boolean;
}

/** «Надіслані»: what the notices are filtered by. */
export type NoticeState = 'draft' | 'sent' | 'received';

/** GET /api/change-notices/registry — a page of all notices of the scope. */
export interface NoticeRegistryPage {
  items: EmployeeNotice[];
  total: number;
  page: number;
  pageSize: number;
}
