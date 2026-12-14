/** Formatting of the values of the military transport duty statement (Annex 1) and its cover letter. */
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import { formatUaLong } from '../../common/utils/dates.utils.js';
import { VTO_DASH, VTO_ORG_FORMS, VTO_ORG_FORM_FALLBACK } from '../vto.constants.js';

/** «09 грудня 2026» — the day with a leading zero, the month in the genitive, the year. */
export function formatUaLongPadded(date: IsoDate): string {
  const [day, ...rest] = formatUaLong(date.slice(0, 10)).split(' ');
  return [day.padStart(2, '0'), ...rest].join(' ');
}

/** The parts of a date for the line «_09_ _грудня_ 20_26_ р.» of the forms: the day, the month, the last two digits. */
export function vtoDateParts(date: IsoDate): { day: string; month: string; year2: string } {
  const [day, month, year] = formatUaLongPadded(date).split(' ');
  return { day, month, year2: year.slice(-2) };
}

/** «індекс, адреса» — the postal code in front unless the address already has it. */
export function orgLocation(org: { address: string; postalCode: string }): string {
  const address = org.address.trim();
  const code = org.postalCode.trim();
  return code && !address.includes(code) ? [code, address].filter(Boolean).join(', ') : address;
}

/** A text of a table cell; empty — a dash. */
export const dash = (value: string | null | undefined): string => (value && value.trim() ? value.trim() : VTO_DASH);

/** A count of a table cell; zero or none — a dash. */
export const countOrDash = (value: number | null | undefined): string => (value ? String(value) : VTO_DASH);

/** Residual value, thousand UAH: up to one decimal with a comma («12,5», «100»); none — a dash. */
export function residualValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return VTO_DASH;
  const rounded = Math.round(value * 10) / 10;
  return String(rounded).replace('.', ',');
}

/**
 * «І. М. ПРІЗВИЩЕ» — the head as he signs the statement (the caption of the form is «прізвище, ініціали»).
 * Accepts the name as stored: «Прізвище Ім’я По батькові» (any case), «Ім’я ПРІЗВИЩЕ», «Ім’я Прізвище».
 */
export function initialsAndSurname(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  const isCapitals = (w: string) => /\p{L}{2}/u.test(w) && w === w.toUpperCase();
  let surname: string;
  let given: string[];
  if (parts.length >= 3 && (isCapitals(parts[0]) || !parts.some(isCapitals))) {
    [surname, ...given] = parts;
  } else if (parts.some(isCapitals)) {
    const i = parts.findIndex(isCapitals);
    surname = parts[i];
    given = parts.filter((_, j) => j !== i);
  } else if (parts.length === 1) {
    [surname] = parts;
    given = [];
  } else {
    // two words are read as «Ім’я Прізвище» (the way the field is filled)
    surname = parts[1];
    given = [parts[0]];
  }
  const initials = given
    .map((w) => w.replace(/^[^\p{L}]+/u, '').charAt(0))
    .filter(Boolean)
    .map((c) => `${c.toUpperCase()}.`);
  return [...initials, surname.toUpperCase()].join(' ');
}

/**
 * How the cover letter names the enterprise in its own sentence: «Товариство» for a company, «Підприємство» for an
 * enterprise…, by the organisational and legal form in the full name; otherwise «підприємство».
 */
export function orgShortForm(fullName: string): { nominative: string; genitive: string } {
  // the legal form stands before the quoted name: «Товариство з обмеженою відповідальністю «Підприємство …»»
  const form = fullName.split(/[«"“]/)[0].trim().toLowerCase();
  const found = VTO_ORG_FORMS.find((f) => f.match.test(form));
  return found ? { nominative: found.nominative, genitive: found.genitive } : { ...VTO_ORG_FORM_FALLBACK };
}
