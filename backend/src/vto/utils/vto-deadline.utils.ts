/**
 * The deadlines of the statement of the military transport duty: by 20 June for the first half-year and by
 * 20 December for the second. A 20th that falls on a Saturday or a Sunday — the last working day before it is advised
 * (plain weekends: no calendar of holidays).
 */
import { addDays, daysBetween, yearOf } from '../../common/utils/dates.utils.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { LetterParams, LetterStatus } from '../../shared/interfaces/letter.interface.js';
import type { VtoLetterRef, VtoPeriod } from '../../shared/interfaces/vto.interface.js';
import { VTO_DEADLINE_DAY, VTO_REMIND_DAYS_BEFORE } from '../vto.constants.js';

const pad = (n: number) => String(n).padStart(2, '0');

/** Saturday or Sunday. */
export function isWeekend(date: IsoDate): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/** The date itself, or the Friday before it when it is a Saturday or a Sunday. */
export function lastWorkingDay(date: IsoDate): IsoDate {
  let d = date;
  while (isWeekend(d)) d = addDays(d, -1);
  return d;
}

/** The half-year (1 — January…June, 2 — July…December) of a year with its deadline. */
export function vtoPeriod(year: number, half: 1 | 2): VtoPeriod {
  const deadline = `${year}-${half === 1 ? '06' : '12'}-${pad(VTO_DEADLINE_DAY)}`;
  return {
    from: `${year}-${half === 1 ? '01-01' : '07-01'}`,
    to: `${year}-${half === 1 ? '06-30' : '12-31'}`,
    deadline,
    submitBy: lastWorkingDay(deadline),
  };
}

/** The half-year a date (the date of a statement) belongs to. */
export function vtoPeriodOf(date: IsoDate): VtoPeriod {
  return vtoPeriod(yearOf(date), Number(date.slice(5, 7)) <= 6 ? 1 : 2);
}

/** The nearest deadline on or after the day: 20 June, 20 December, then 20 June of the next year. */
export function nearestVtoPeriod(today: IsoDate): VtoPeriod {
  const year = yearOf(today);
  const first = vtoPeriod(year, 1);
  if (today <= first.deadline) return first;
  const second = vtoPeriod(year, 2);
  return today <= second.deadline ? second : vtoPeriod(year + 1, 1);
}

/** Days from the day to the advised date (never negative for the nearest deadline). */
export function vtoDaysLeft(today: IsoDate, period: VtoPeriod): number {
  return Math.max(0, daysBetween(today, period.submitBy));
}

/**
 * The reminder due on the day: from the 1st of the deadline month — the first one, from 5 days before the 20th — the
 * second one, through the 20th. `refDate` is the day the reminder stands for (it is sent once per legal entity and
 * day, so a day the job did not run is made up the next one). Null — outside the window.
 */
export function vtoReminderDue(today: IsoDate): { period: VtoPeriod; refDate: IsoDate } | null {
  const period = nearestVtoPeriod(today);
  const start = `${period.deadline.slice(0, 8)}01`;
  if (today < start || today > period.deadline) return null;
  const soon = addDays(period.deadline, -VTO_REMIND_DAYS_BEFORE);
  return { period, refDate: today >= soon ? soon : start };
}

/** A letter «Відомість ВТО» as the deadline needs it: its status and the date of its statement. */
export interface VtoLetterRow {
  id: string;
  number: string;
  date: IsoDate;
  status: LetterStatus;
  params: Record<string, unknown> | LetterParams;
  createdAt?: Date;
}

/** The date the statement of a letter is made as of (the letter date for an older one without it). */
export const vtoReportDate = (l: VtoLetterRow): IsoDate => (l.params as LetterParams)?.reportDate ?? l.date;

const inPeriod = (l: VtoLetterRow, p: VtoPeriod) => {
  const d = vtoReportDate(l);
  return d >= p.from && d <= p.to;
};

/** A statement of the half-year has been handed over to the TCK. */
export function vtoSentIn(letters: VtoLetterRow[], period: VtoPeriod): boolean {
  return letters.some((l) => l.status === 'SENT' && inPeriod(l, period));
}

/** The letter of the half-year the banner links to: the latest sent one, otherwise the latest draft. */
export function latestVtoLetter(letters: VtoLetterRow[], period: VtoPeriod): VtoLetterRef | null {
  const latestFirst = letters
    .filter((l) => inPeriod(l, period))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  const pick = latestFirst.find((l) => l.status === 'SENT') ?? latestFirst[0];
  return pick
    ? { id: pick.id, number: pick.number, date: pick.date, status: pick.status, reportDate: vtoReportDate(pick) }
    : null;
}
