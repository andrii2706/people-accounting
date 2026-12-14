import type { IsoDate } from './common.interface.js';
import type { Organization } from '../../organization/organization.entity.js';
import type { ResponsibleInfo } from './document.interface.js';

/** What a file of the card is: a copy of a military registration document (ВОД). */
export type EmployeeFileKind = 'VOD_COPY';

/** A file of the card as the page sees it (never the storage key). */
export interface EmployeeFileView {
  id: string;
  kind: EmployeeFileKind;
  filename: string;
  mime: string;
  size: number;
  createdAt: Date;
}

/** A file as multer hands it over. */
export interface UploadedEmployeeFile {
  originalname: string;
  buffer: Buffer;
  size?: number;
}

/** A line of the case inventory: one person and his copies. */
export interface CaseInventoryRow {
  fullName: string;
  /** «Військовий квиток; тимчасове посвідчення» — the kinds of his documents as in the card. */
  documents: string;
  copies: number;
  /** For the removed: «звільнено 01.12.2026», «знято з військового обліку». */
  note: string;
}

/** The copies kept with one list (п. 37). */
export interface CaseInventoryGroup {
  title: string;
  rows: CaseInventoryRow[];
}

export interface CaseInventoryInput {
  org: Organization;
  date: IsoDate;
  /** With the lists, list by list (п. 37). */
  groups: CaseInventoryGroup[];
  /** A case of its own: the people removed from the registration (п. 38). */
  removed: CaseInventoryRow[];
  responsible: ResponsibleInfo | null;
}
