import type { IsoDate } from './common.interface.js';
import type { Organization } from '../../organization/organization.entity.js';

/** A line of the acknowledgement sheet «№ | ПІБ | Дата ознайомлення | Підпис». */
export interface RulesSheetRow {
  fullName: string;
  /** Already signed on this day — printed; empty — filled in by hand. */
  acknowledgedAt: IsoDate | null;
}

export interface RulesSheetInput {
  org: Organization;
  rows: RulesSheetRow[];
  /** The day the sheet is printed (the heading). */
  date: IsoDate;
}

/** The result of the bulk mark «ознайомлені з правилами». */
export interface RulesAcknowledgeResult {
  /** Cards that got the date. */
  updated: number;
  /** Cards that already had this very date. */
  unchanged: number;
}
