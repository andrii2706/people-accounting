import type {
  EmployeeSnapshot,
  SnapshotField,
  SnapshotListField,
  VersionSource,
} from '../../shared/interfaces/employee-version.interface.js';

export const VERSION_SOURCE_LABELS: Record<VersionSource, string> = {
  BASELINE: 'Початкова версія',
  CREATE: 'Створено картку',
  IMPORT: 'Імпорт',
  UPDATE: 'Змінено дані',
  DISMISS: 'Звільнено',
  RESTORE: 'Повернуто попередні дані',
};

export const SNAPSHOT_LIST_FIELDS: SnapshotListField[] = [
  'militaryDocuments',
  'educations',
  'positions',
  'familyMembers',
];

/** The card as a person reads it: sections and the order of the fields. */
export const VERSION_SECTIONS: { title: string; fields: SnapshotField[] }[] = [
  {
    title: 'Особисті дані',
    fields: [
      'lastName',
      'firstName',
      'middleName',
      'gender',
      'birthDate',
      'rnokpp',
      'personnelNumber',
      'phone',
      'email',
      'registeredAddress',
      'actualAddress',
      'maritalStatus',
      'familyMembers',
    ],
  },
  {
    title: 'Паспорт',
    fields: [
      'passportType',
      'passportSeries',
      'passportNumber',
      'passportIssuedBy',
      'passportIssuedAt',
      'foreignPassportSeries',
      'foreignPassportNumber',
      'foreignPassportIssuedBy',
      'foreignPassportIssuedAt',
      'foreignPassportValidUntil',
    ],
  },
  {
    title: 'Освіта',
    fields: ['educations', 'educationLevel', 'educationSpecialty', 'educationDocument', 'educationDocumentDate'],
  },
  {
    title: 'Робота',
    fields: [
      'legalEntityId',
      'hireDate',
      'hireOrderDocName',
      'hireOrderNumber',
      'hireOrderDate',
      'positions',
      'position',
      'department',
      'positionSince',
      'positionOrder',
      'dismissalDate',
      'dismissalOrderDocName',
      'dismissalOrderNumber',
      'dismissalOrderDate',
      'isDriver',
      'rulesAcknowledgedAt',
    ],
  },
  {
    title: 'Військовий облік',
    fields: [
      'militaryRegistered',
      'rankCode',
      'rankCustom',
      'rankCustomComposition',
      'navy',
      'vos',
      'trainingProfile',
      'accountingCategory',
      'servedInArmy',
      'registryNumber',
      'tckId',
      'tckRegisteredAt',
      'militaryDocuments',
      'fitness',
      'fitnessBasis',
      'fitnessDate',
      'nextVlkDate',
    ],
  },
  {
    title: 'Бронювання та відстрочка',
    fields: [
      'reserved',
      'reservedBy',
      'reservedByName',
      'reservedByEdrpou',
      'reservationUntil',
      'specialAccountingCertificate',
      'deferralConscriptionBasis',
      'deferralMobilizationBasis',
      'deferralUntil',
      'deferralUntilMobilizationEnd',
      'partTimeNotInQuota',
    ],
  },
  {
    title: 'Резерв і мобілізація',
    fields: [
      'reserveTeamNumber',
      'mobilizationOrderDate',
      'mobilizedAt',
      'mobilizationReleaseOrder',
      'demobilizedAt',
      'readmissionOrder',
      'militaryServiceInfo',
    ],
  },
  { title: 'Примітки', fields: ['notes'] },
];

/** Mirrors of the lists: shown and restored through the list itself whenever the card has one. */
export const LIST_MIRRORS: Partial<Record<SnapshotListField, SnapshotField[]>> = {
  positions: ['position', 'department', 'positionSince', 'positionOrder'],
  educations: ['educationLevel', 'educationSpecialty', 'educationDocument', 'educationDocumentDate'],
};

/** Differs, but is never restored from a version — with the reason shown to the user. */
export const NOT_RESTORABLE: Partial<Record<SnapshotField, string>> = {
  legalEntityId: 'Переведення до іншої юридичної особи виконує головний адміністратор у картці працівника',
};

/**
 * Fields added to the card after the versions appeared: what a version saved before them reads as — so an old version
 * never looks «changed» against a new one only because it lacks the field. The card on a past date takes such a field
 * from the live card instead (snapshot-defaults.utils, employeeFromSnapshot).
 */
export const SNAPSHOT_DEFAULTS: Partial<EmployeeSnapshot> = { isDriver: false, rulesAcknowledgedAt: null };

export const VERSION_NOT_FOUND = 'Збережену версію картки не знайдено';
export const NOTHING_TO_RESTORE = 'Дані цієї версії не відрізняються від поточних — повертати нічого';
export const RESTORE_REASON_MAX = 500;
/** Versions shown in the card (the latest first). */
export const VERSIONS_SHOWN = 200;
