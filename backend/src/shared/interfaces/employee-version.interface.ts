import type { IsoDate } from './common.interface.js';
import type { CompositionKey, FamilyRelation, MaritalStatus } from './dictionary.interface.js';

/** How a version of the card appeared. */
export type VersionSource = 'BASELINE' | 'CREATE' | 'IMPORT' | 'UPDATE' | 'DISMISS' | 'RESTORE';

export interface SnapshotMilitaryDocument {
  type: string;
  series: string;
  number: string;
  issuedBy: string;
  issuedAt: IsoDate | null;
  generatedDate: IsoDate | null;
  generatedTime: string;
}

export interface SnapshotEducation {
  level: string;
  institution: string;
  specialty: string;
  document: string;
  documentDate: IsoDate | null;
}

export interface SnapshotPosition {
  position: string;
  department: string;
  since: IsoDate | null;
  orderDocName: string;
  orderNumber: string;
  orderDate: IsoDate | null;
}

export interface SnapshotFamilyMember {
  relation: FamilyRelation;
  lastName: string;
  firstName: string;
  middleName: string;
  birthDate: IsoDate | null;
}

/** The data of an employee card as one value: the columns of the card and its lists. */
export interface EmployeeSnapshot {
  personnelNumber: string;
  gender: 'M' | 'F';
  lastName: string;
  firstName: string;
  middleName: string;
  rnokpp: string;
  birthDate: IsoDate | null;
  phone: string;
  email: string;
  registeredAddress: string;
  actualAddress: string;
  passportType: 'ID_CARD' | 'BOOK';
  passportSeries: string;
  passportNumber: string;
  passportIssuedBy: string;
  passportIssuedAt: IsoDate | null;
  foreignPassportSeries: string;
  foreignPassportNumber: string;
  foreignPassportIssuedBy: string;
  foreignPassportIssuedAt: IsoDate | null;
  foreignPassportValidUntil: IsoDate | null;
  educationLevel: string;
  educationSpecialty: string;
  educationDocument: string;
  educationDocumentDate: IsoDate | null;
  maritalStatus: MaritalStatus | null;
  position: string;
  department: string;
  positionOrder: string;
  positionSince: IsoDate | null;
  hireDate: IsoDate | null;
  hireOrderDocName: string;
  hireOrderNumber: string;
  hireOrderDate: IsoDate | null;
  dismissalDate: IsoDate | null;
  dismissalOrderDocName: string;
  dismissalOrderNumber: string;
  dismissalOrderDate: IsoDate | null;
  /**
   * Absent in the versions saved before the field appeared — read as false (SNAPSHOT_DEFAULTS) for the history; the card
   * on a past date keeps the live value instead (employeeFromSnapshot).
   */
  isDriver: boolean;
  /** The day the rules were brought under signature (п. 34). Absent in older versions — read as null. */
  rulesAcknowledgedAt: IsoDate | null;
  militaryRegistered: boolean;
  registryNumber: string;
  rankCode: number | null;
  rankCustom: string | null;
  rankCustomComposition: CompositionKey | null;
  navy: boolean;
  vos: string;
  trainingProfile: string;
  accountingCategory: string;
  servedInArmy: boolean;
  legalEntityId: string | null;
  tckId: string | null;
  /** The name of the TCK on the day of the version (the directory may change later). */
  tckName: string;
  tckRegisteredAt: IsoDate | null;
  fitness: string;
  fitnessBasis: string;
  fitnessDate: IsoDate | null;
  nextVlkDate: IsoDate | null;
  reserved: boolean;
  specialAccountingCertificate: string;
  reservationUntil: IsoDate | null;
  reservedBy: 'COMPANY' | 'OTHER';
  reservedByName: string;
  reservedByEdrpou: string;
  deferralConscriptionBasis: string;
  deferralMobilizationBasis: string;
  deferralUntil: IsoDate | null;
  deferralUntilMobilizationEnd: boolean;
  partTimeNotInQuota: boolean;
  reserveTeamNumber: string;
  mobilizationOrderDate: IsoDate | null;
  militaryServiceInfo: string;
  mobilizedAt: IsoDate | null;
  mobilizationReleaseOrder: string;
  demobilizedAt: IsoDate | null;
  readmissionOrder: string;
  notes: string;
  militaryDocuments: SnapshotMilitaryDocument[];
  educations: SnapshotEducation[];
  positions: SnapshotPosition[];
  familyMembers: SnapshotFamilyMember[];
}

export type SnapshotField = keyof EmployeeSnapshot;
export type SnapshotListField = 'militaryDocuments' | 'educations' | 'positions' | 'familyMembers';

/** How a version is saved: where it came from and what the user said about the change. */
export interface VersionCaptureOptions {
  source: VersionSource;
  effectiveDate?: IsoDate | null;
  basis?: string;
  reason?: string;
  restoredFromId?: string | null;
  auditLogId?: string | null;
}

/** Extra facts of a save that is not a plain edit (EmployeesService.update). */
export interface UpdateEmployeeOptions {
  source?: VersionSource;
  reason?: string;
  restoredFromId?: string | null;
  /** «версія № 3» — goes into the entry of «Історія змін». */
  restoredFromLabel?: string;
}

/** A version in the list of the card: who, when, how — and the names of the fields it changed. */
export interface VersionSummary {
  id: string;
  number: number;
  source: VersionSource;
  sourceLabel: string;
  effectiveDate: IsoDate;
  basis: string;
  reason: string;
  restoredFromNumber: number | null;
  changedFields: string[];
  createdAt: Date;
  createdByName: string;
  /** The data of this version are the data of the card now. */
  current: boolean;
}

/** One field of the card in a version, next to what the card says now. */
export interface VersionFieldView {
  field: string;
  label: string;
  /** The value in the version, as shown to a person ('' — empty). */
  value: string;
  /** The value in the card now. */
  current: string;
  changed: boolean;
  /** May be chosen in «Повернути попередні дані». */
  restorable: boolean;
  /** Why not, when it differs but cannot be restored. */
  lockedReason?: string;
}

export interface VersionSectionView {
  title: string;
  rows: VersionFieldView[];
}

/** «Було → стало» of one field between two versions. */
export interface VersionChangeView {
  field: string;
  label: string;
  from: string;
  to: string;
}

/** The card as it was in a version — read-only, with the differences from the card now. */
export interface VersionCardView {
  employeeId: string;
  fullName: string;
  version: VersionSummary;
  /** The date asked for («станом на»); null when a version was opened directly. */
  asOf: IsoDate | null;
  /** false — nothing was saved on or before the date: the earliest saved version is shown instead. */
  exact: boolean;
  sections: VersionSectionView[];
  /** How many fields differ from the card now. */
  differences: number;
  /** What this version changed compared with the previous one. */
  changes: VersionChangeView[];
  previousNumber: number | null;
}
