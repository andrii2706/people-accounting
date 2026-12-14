import type { IsoDate } from '../../shared/interfaces/common.interface.js';

const KYIV_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day of `moment` in Kyiv, which is not its UTC day around midnight. */
export function kyivIsoDate(moment: Date): IsoDate {
  return KYIV_DATE.format(moment);
}

export function todayIso(): IsoDate {
  return kyivIsoDate(new Date());
}

export function isIsoDate(value: unknown): value is IsoDate {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Full years on a date (formula список!AZ6). */
export function fullYears(birthDate: IsoDate | null | undefined, at: IsoDate): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ay, am, ad] = at.split('-').map(Number);
  let years = ay - by;
  if (am < bm || (am === bm && ad < bd)) years -= 1;
  return years;
}

/** dd.mm.yyyy — like TEXT(x,"dd.mm.yyyy") in the Excel file. */
export function formatUa(date: IsoDate | null | undefined, empty = '__________'): string {
  if (!date) return empty;
  const [y, m, d] = date.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function yearOf(date: IsoDate): number {
  return Number(date.slice(0, 4));
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

const MONTHS_GENITIVE = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
];

/** "6 вересня 2026" — as in the operational report (OCL!L8). */
export function formatUaLong(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS_GENITIVE[m - 1]} ${y}`;
}

/** "“14” серпня 2026 р." — the date style of the official forms. */
export function formatUaQuoted(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number);
  return `“${String(d).padStart(2, '0')}” ${MONTHS_GENITIVE[m - 1]} ${y} р.`;
}

/** The 5th day of the month after `date`. */
export function fifthOfNextMonth(date: IsoDate): IsoDate {
  const [y, m] = date.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-05` : `${y}-${String(m + 1).padStart(2, '0')}-05`;
}

/** The same day `months` later; the 31st of a shorter month becomes its last day. */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}
