import type { IsoDate } from './common.interface.js';
import type { MAX_LENGTH } from '../../military/employee-rules.js';
import type { Employee } from '../../employees/entities/employee.entity.js';
import type { MilitaryDocument } from '../../employees/entities/military-document.entity.js';
import type { ChangeType, CompositionKey, DutyCategory, ListGroup } from './dictionary.interface.js';
export interface MilitaryRecord {
  /** Is on military registration (false — removed/excluded or not subject to registration). */
  militaryRegistered: boolean;
  gender: 'M' | 'F';
  birthDate: IsoDate | null;
  rankCode: number | null;
  /** «Інше звання»: the composition chosen in the card (the rules follow it). */
  rankCustomComposition?: CompositionKey | null;
  navy: boolean;
  hireDate: IsoDate | null;
  dismissalDate: IsoDate | null;
  reserveTeamNumber: string | null;
  mobilizationOrderDate: IsoDate | null;
  reserved: boolean;
  reservationBasis: string | null;
  reservationUntil: IsoDate | null;
  /** OTHER — reserved by another legal entity: the mark is enough, the term is optional. */
  reservedBy?: 'COMPANY' | 'OTHER';
  specialAccountingCertificate: string | null;
  deferralUntil: IsoDate | null;
  nextVlkDate: IsoDate | null;
  mobilizedAt: IsoDate | null;
  demobilizedAt: IsoDate | null;
  registryNumber: string | null;
  tckId: string | null;
  militaryDocNumber: string | null;
  /** At least one military document is added (even without a number). */
  hasMilitaryDocument?: boolean;
  /** Has an electronic document (єВОД, Резерв+) — it has no number, so none is asked for. */
  hasElectronicDocument?: boolean;
  trainingProfile: string | null;
}

/** Row of the operational report (Annex 12): 1.1 / 1.2 / 1.3 / 2. */
export type OperationalRow = '1.1' | '1.2' | '1.3' | '2';

export type WarningLevel = 'danger' | 'warning' | 'info';

/** A warning in the employee list: what and how serious, without the text. */
export interface WarningSummary {
  code: string;
  level: WarningLevel;
}

export interface RecordWarning {
  code: string;
  level: WarningLevel;
  message: string;
  /** Date the warning is about (term end, next ВЛК…): a new date makes it a new in-app notification. */
  ref?: string;
}

export type MaxLengthField = keyof typeof MAX_LENGTH;

export type EmployeeFields = Pick<Employee, keyof Employee>;

export type MilitaryDocumentFields = Pick<
  MilitaryDocument,
  'type' | 'series' | 'number' | 'issuedBy' | 'issuedAt' | 'generatedDate' | 'generatedTime'
>;

/**
 * Registration data whose change produces a TCK notice: the value as it goes into the notice,
 * compared before / after saving. All data changes of a person go into one notice.
 */
export interface ChangeRule {
  type: ChangeType;
  value: (e: Employee) => string;
  /** Do not create a change if the new value is empty (e.g. an address was cleared). */
  requireValue?: boolean;
}

export interface HistoryEntry {
  id: string;
  action: string;
  actionLabel: string;
  userName: string;
  createdAt: Date;
  changes: { field: string; label: string; from: string; to: string }[];
  /** The version of the card this entry produced (entries written before the versions have none). */
  versionId?: string;
  versionNumber?: number;
}

export interface EmployeeDerived {
  fullName: string;
  age: number | null;
  rankTitle: string;
  compositionLabel: string;
  /** The VOS as printed for the rank (officers — 6 digits, the others — the first 3, conscripts — none). */
  vosText: string;
  dutyCategory: DutyCategory | null;
  listGroup: ListGroup | null;
  employed: boolean;
  onLists: boolean;
  mobilized: boolean;
  reserved: boolean;
  warnings: RecordWarning[];
}

/** «АА 123456» split into series and number. */
export interface DocNumberParts {
  series: string;
  number: string;
}

/** A deferral that ends soon — one line of the reminder letter. */
export interface DueDeferral {
  e: Employee;
  end: IsoDate;
}

/** A list item whose warnings are reduced to code + level. */
export type WithWarningSummary<T extends { warnings: RecordWarning[] }> = Omit<T, 'warnings'> & {
  warnings: WarningSummary[];
};

/** The fields whose changes are kept with the date they happened. */
export type HistoryField = 'phone' | 'email' | 'registeredAddress' | 'actualAddress' | 'passport' | 'tck';

/** One change of a contact, an address, the passport or the TCK — as the card shows it. */
export interface FieldHistoryView {
  id: string;
  field: HistoryField;
  oldValue: string;
  newValue: string;
  effectiveDate: string;
  oldEffectiveDate: string | null;
  basis: string;
  createdAt: Date;
}

/** The notice about the dismissal of a dismissed employee: sent (letter №), waiting (until), not needed. */
export interface DismissalNoticeView {
  status: 'SENT' | 'IN_LETTER' | 'PENDING' | 'NONE';
  letterNumber: string | null;
  deadline: string | null;
}

/** Employees without a TCK whose military document was issued by this TCK — offered to fill in. */
export interface TckMatchView {
  id: string;
  fullName: string;
  issuedBy: string;
}
