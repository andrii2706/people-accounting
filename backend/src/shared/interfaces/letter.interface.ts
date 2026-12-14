import type { IsoDate } from './common.interface.js';
import type { ListGroup } from './dictionary.interface.js';
import type {
  VtoDisposalRef,
  VtoDisposalSnapshot,
  VtoStatementSnapshot,
  VtoStatementSummary,
} from './vto.interface.js';
export type LetterType =
  'CHANGE_NOTICE' | 'LISTS' | 'OPERATIONAL_REPORT' | 'VTO_STATEMENT' | 'VTO_DISPOSAL_NOTICE' | 'OTHER';

/** DRAFT — in preparation; SENT — handed over to the TCK (Ukrposhta, by hand, document management system etc.). */
export type LetterStatus = 'DRAFT' | 'SENT';

/**
 * How the letter was handed over to the TCK: POST — Ukrposhta registered letter with an inventory (form 107);
 * HAND — by hand, the TCK stamps the copy; EDMS — the document management system (СЕВ ОВВ / СЕД);
 * EMAIL — e-mail with a qualified e-signature.
 */
export type SentMethod = 'POST' | 'HAND' | 'EDMS' | 'EMAIL';

/** A proof file uploaded through multer. */
export interface UploadedProof {
  originalname: string;
  buffer: Buffer;
  size: number;
}

/** A file that proves the letter was handed over: a stamped copy, a post receipt, a delivery notice. */
export interface LetterProofSummary {
  id: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedByName: string;
  createdAt: Date;
}

/** Number and date of a letter a document is attached to. */
export interface LetterNumberDate {
  number: string;
  date: IsoDate;
}

/** Order dates that start the notification term of a hire / dismissal. */
export interface ChangeOrderDates {
  hireOrderDate: IsoDate | null;
  dismissalOrderDate: IsoDate | null;
}

/** Aggregate rows read with getRawMany / getRawOne. */
export interface EmployeeCountRow {
  employeeId: string;
  count: number;
}

export interface MaxNumberRow {
  max: number;
}

/** Parameters a list / report letter was generated with (stored with the letter). */
export interface LetterParams {
  reportDate?: string;
  groups?: ListGroup[] | null;
  employeeIds?: string[] | null;
  /** Extract about the people registered at the letter's TCK. */
  byTck?: boolean;
  /** Formed lists («Сформувати») the letter prints. */
  snapshotId?: string;
  /**
   * «Відомість ВТО»: everything the statement prints, frozen when the letter was formed — the JSON encrypted with the
   * keys of the cards (a plain object only in letters formed before the encryption, dev databases). Read it with
   * readVtoSnapshot(); never sent through the letter API.
   */
  vto?: string | VtoStatementSnapshot;
  /** «Відомість ВТО»: the counts of the statement for the lists and the UI — no personal data. */
  vtoSummary?: VtoStatementSummary;
  /**
   * «Повідомлення про відчуження» (VTO_DISPOSAL_NOTICE): the vehicles it reports, frozen when the letter was formed —
   * encrypted (the new owner may be a person). Read it with readDisposalSnapshot(); never sent through the letter API.
   */
  vtoDisposal?: string | VtoDisposalSnapshot;
  /** VTO_DISPOSAL_NOTICE: which disposals it reports — vehicle ids and dates only (the 7-day term reads them). */
  vtoDisposalRefs?: VtoDisposalRef[];
}
