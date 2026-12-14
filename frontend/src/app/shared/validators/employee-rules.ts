/**
 * Employee card validation rules — the SINGLE source for the frontend and backend.
 * Copies: frontend/src/app/shared/validators/employee-rules.ts and backend/src/military/employee-rules.ts — keep them identical
 * (apart from the import path of the shared interfaces)
 * (after moving to a monorepo — one package @military/shared).
 * No dependencies on Angular/NestJS.
 */
import type { DocNumberParts } from '../interfaces/employee.interface';

/** Maximum length of string fields = column length in the DB. */
export const MAX_LENGTH = {
  personnelNumber: 30,
  lastName: 100,
  firstName: 100,
  middleName: 100,
  rnokpp: 10,
  phone: 20,
  email: 200,
  registeredAddress: 500,
  actualAddress: 500,
  passportSeries: 2,
  passportNumber: 9,
  passportIssuedBy: 300,
  foreignPassportSeries: 2,
  foreignPassportNumber: 6,
  foreignPassportIssuedBy: 300,
  educationLevel: 100,
  educationSpecialty: 300,
  educationDocument: 300,
  educationInstitution: 300,
  position: 300,
  department: 200,
  positionOrder: 300,
  hireOrderDocName: 100,
  hireOrderNumber: 50,
  dismissalOrderDocName: 100,
  dismissalOrderNumber: 50,
  orderDocName: 100,
  orderNumber: 50,
  registryNumber: 50,
  rankCustom: 60,
  vos: 10,
  trainingProfile: 200,
  accountingCategory: 1,
  docType: 150,
  docSeries: 3,
  docNumber: 50,
  docIssuedBy: 300,
  docGeneratedTime: 5,
  fitness: 300,
  fitnessBasis: 200,
  reservationBasis: 500,
  specialAccountingCertificate: 100,
  reservedByName: 300,
  reservedByEdrpou: 8,
  deferralConscriptionBasis: 500,
  deferralMobilizationBasis: 500,
  reserveTeamNumber: 100,
  militaryServiceInfo: 5000,
  mobilizationReleaseOrder: 50,
  readmissionOrder: 50,
  notes: 5000,
  changeBasis: 1000,
} as const;

export const PATTERN = {
  /** Letters of any alphabet, apostrophe, hyphen, space. */
  name: /^[\p{L}][\p{L}'’ʼ\-\s.]*$/u,
  rnokpp: /^\d{10}$/,
  phone: /^\+?[\d\s()-]{10,20}$/,
  /** International format: «+» and 7–15 digits — the country code and the number, nothing else. */
  phoneE164: /^\+\d{7,15}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  /** Booklet passport: two Cyrillic letters + 6 digits. */
  passportBookSeries: /^[А-ЩЬЮЯҐЄІЇа-щьюяґєії]{2}$/u,
  passportBookNumber: /^\d{6}$/,
  /** ID card: 9 digits, issuing authority — a 4-digit code. */
  idCardNumber: /^\d{9}$/,
  idCardIssuer: /^\d{4}$/,
  foreignSeries: /^[A-Za-z]{2}$/,
  foreignNumber: /^\d{6}$/,
  docSeries: /^\p{L}{1,3}$/u,
  docNumber: /^[\p{L}\d/-]{1,50}$/u,
  /** Military occupational specialty: officers — 6 characters, others — 3 (note in the Excel file, column DD). */
  /** Officers: 6 digits, optionally a letter at the end (021101, 021101А); «021-101» is accepted too. */
  vosOfficer: /^\d{3}[ -]?\d{3}[ -]?\p{L}?$/u,
  /** Rank-and-file, sergeants, petty officers: 3 or 6 digits, optionally a letter at the end (100, 100915, 837А). */
  vosOther: /^\d{3}(?:[ -]?\d{3})?[ -]?\p{L}?$/u,
  accountingCategory: /^[12]$/,
  /** Time the e-document was generated: HH:MM. */
  docGeneratedTime: /^([01]\d|2[0-3]):[0-5]\d$/,
  edrpou: /^\d{8}$/,
  /** Company code: ЄДРПОУ (8 digits) or РНОКПП of a sole proprietor (10 digits). */
  companyCode: /^(\d{8}|\d{10})$/,
  postalCode: /^\d{5}$/,
  registryNumber: /^[\p{L}\d\-/ ]{1,50}$/u,
} as const;

export const MESSAGE = {
  required: 'Обов’язкове поле',
  tooLong: (max: number) => `Не більше ${max} символів`,
  name: 'Лише літери, апостроф і дефіс',
  rnokpp: 'РНОКПП — рівно 10 цифр',
  phone: 'Формат: +380 67 123 45 67',
  phoneE164: 'Номер — лише цифри після коду країни, напр. +380671234567',
  email: 'Некоректний email — приклад: name@company.ua',
  emailList: 'Перелік email через кому, напр. hr@company.ua, boss@company.ua',
  postalCode: 'Поштовий індекс — 5 цифр, напр. 79000',
  companyCode: 'ЄДРПОУ — 8 цифр або РНОКПП ФОП — 10 цифр',
  passportBookSeries: 'Серія — дві літери кирилицею, напр. КС',
  passportBookNumber: 'Номер паспорта-книжечки — 6 цифр',
  idCardNumber: 'Номер ID-картки — 9 цифр',
  idCardIssuer: 'Для ID-картки — 4-значний код органу, напр. 4610',
  foreignSeries: 'Серія — дві латинські літери, напр. FA',
  foreignNumber: 'Номер — 6 цифр',
  docSeries: 'Серія — 1–3 літери',
  docNumber: 'Лише літери, цифри, «-» та «/»',
  vosOfficer: 'Для офіцерів ВОС — 6 цифр, можна з літерою в кінці: 021101 або 021101А',
  vosOther: 'ВОС — 3 або 6 цифр, можна з літерою в кінці: 100, 100915 або 837А',
  accountingCategory: 'Категорія обліку / розряд — 1 або 2',
  docGeneratedTime: 'Час у форматі ГГ:ХХ, напр. 10:15',
  edrpou: 'Код ЄДРПОУ — 8 цифр, напр. 12345678',
  registryNumber: 'Лише цифри, літери, «-» та «/»',
  futureDate: 'Дата не може бути в майбутньому',
  beforeBirth: 'Раніше за дату народження',
  invalidDate: 'Некоректна дата',
} as const;

/** Dates that cannot be in the future. */
export const NOT_FUTURE_DATES = [
  'birthDate',
  'passportIssuedAt',
  'foreignPassportIssuedAt',
  'educationDocumentDate',
  'tckRegisteredAt',
  'fitnessDate',
  'mobilizationOrderDate',
  'mobilizedAt',
  'demobilizedAt',
  'rulesAcknowledgedAt',
] as const;

/** Document dates that cannot be earlier than the date of birth. */
export const AFTER_BIRTH_DATES = [
  'passportIssuedAt',
  'foreignPassportIssuedAt',
  'educationDocumentDate',
  'hireDate',
  'tckRegisteredAt',
] as const;

/**
 * RNOKPP contains the date of birth (first 5 digits — days since 31.12.1899)
 * and the sex (9th digit: odd — male). Returns mismatches as hints, not as errors.
 */
export function rnokppMismatch(
  rnokpp: string,
  birthDate: string,
  gender: 'M' | 'F',
): string | null {
  if (!PATTERN.rnokpp.test(rnokpp)) return null;
  const days = Number(rnokpp.slice(0, 5));
  const encoded = new Date(Date.UTC(1899, 11, 31) + days * 86_400_000).toISOString().slice(0, 10);
  const genderDigit = Number(rnokpp[8]);
  const encodedGender = genderDigit % 2 === 1 ? 'M' : 'F';
  const problems: string[] = [];
  if (birthDate && encoded !== birthDate) {
    const [y, m, d] = encoded.split('-');
    problems.push(`за РНОКПП дата народження ${d}.${m}.${y}`);
  }
  if (encodedGender !== gender)
    problems.push(`за РНОКПП стать ${encodedGender === 'M' ? 'чоловіча' : 'жіноча'}`);
  return problems.length ? `Перевірте: ${problems.join(', ')}` : null;
}

/** VOS as stored: without spaces and hyphens, the letter in upper case («021-101 а» → «021101А»). */
export function normalizeVos(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Military document in electronic form (Резерв+, «єВОД», «е-ВОД»): it has no series or number —
 * it is identified by the date and time it was generated.
 */
export function isElectronicDocType(type: string | null | undefined): boolean {
  const t = (type ?? '').trim().toLowerCase();
  return /електрон|резерв\s*\+/u.test(t) || /^[еєe][-\s]?вод(?!\p{L})/u.test(t);
}

/**
 * Number of a paper document from free text: «№ 123456», «АА 123456», «АА№123456» →
 * series and number separately. Unrecognised text is returned as it is.
 */
export function splitDocNumber(text: string): DocNumberParts {
  const compact = text.trim().replace(/^№\s*/u, '');
  const m = /^(\p{L}{1,3})?\s*№?\s*(\d[\d\s/-]*\d|\d)$/u.exec(compact);
  if (!m) return { series: '', number: compact };
  return { series: (m[1] ?? '').toUpperCase(), number: m[2].replace(/\s/g, '') };
}

/**
 * Any written phone → «+<code><digits>»: «067 123 45 67» and «380671234567» → «+380671234567».
 * Text that is not a phone is returned as typed (validation explains).
 */
export function normalizePhone(value: string): string {
  const v = value.trim();
  if (!v) return '';
  const digits = v.replace(/\D/g, '');
  if (!/^[+\d\s()-]+$/.test(v) || digits.length < 7) return v;
  if (v.startsWith('+')) return `+${digits}`;
  if (digits.length === 10 && digits.startsWith('0')) return `+38${digits}`;
  if (digits.length === 12 && digits.startsWith('380')) return `+${digits}`;
  return `+${digits}`;
}
