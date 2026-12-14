/** How a version of the card appeared. */
export type VersionSource = 'BASELINE' | 'CREATE' | 'IMPORT' | 'UPDATE' | 'DISMISS' | 'RESTORE';

/** A saved version of an employee card (prepared by the server). */
export interface VersionSummary {
  id: string;
  number: number;
  source: VersionSource;
  sourceLabel: string;
  /** The day the data of the version took effect. */
  effectiveDate: string;
  basis: string;
  /** Why earlier data was restored (RESTORE only). */
  reason: string;
  restoredFromNumber: number | null;
  /** Names of the fields the version changed. */
  changedFields: string[];
  createdAt: string;
  createdByName: string;
  /** The data of this version are the data of the card now. */
  current: boolean;
}

/** One field of the card in a version, next to what the card says now. */
export interface VersionField {
  field: string;
  label: string;
  /** '' — empty; a list — one line per entry. */
  value: string;
  current: string;
  changed: boolean;
  restorable: boolean;
  lockedReason?: string;
}

export interface VersionSection {
  title: string;
  rows: VersionField[];
}

/** «Було → стало» of one field between two versions. */
export interface VersionChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

/** The card as it was in a version — read-only, with the differences from the card now. */
export interface VersionCard {
  employeeId: string;
  fullName: string;
  version: VersionSummary;
  /** The date asked for; null when a version was opened directly. */
  asOf: string | null;
  /** false — nothing was saved by the date: the earliest saved version is shown. */
  exact: boolean;
  sections: VersionSection[];
  differences: number;
  changes: VersionChange[];
  previousNumber: number | null;
}

/** «Повернути попередні дані». */
export interface RestoreVersionPayload {
  fields?: string[];
  reason: string;
  changeMeta?: { effectiveDate?: string; basis?: string; notify?: boolean };
}

/** The form of the restore window. */
export interface RestoreForm {
  reason: string;
  effectiveDate: string;
  basis: string;
  notify: boolean;
}

/** What the page of the saved data shows: the whole card of the version or only what differs. */
export type VersionViewMode = 'all' | 'diff';
