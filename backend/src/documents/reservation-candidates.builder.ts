/**
 * «Кандидати на бронювання»: an internal list (not a form of the Procedure) of the employees liable for military
 * service who work on the date, are not reserved and have no deferral in force — to plan the reservation.
 */
import { formatUa } from '../common/utils/dates.utils.js';
import type { ResponsibleInfo } from '../shared/interfaces/document.interface.js';
import type { ReservationCandidate } from '../shared/interfaces/report.interface.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import { executor } from './builders.js';
import { CONTENT_WIDTH, empty, p, render, section, table } from './docx-kit.js';

export const CANDIDATES_TITLE = 'Перелік кандидатів на бронювання';
export const CANDIDATES_NOTE =
  'Працівники — військовозобов’язані, які працюють на дату переліку, не заброньовані і не мають чинної відстрочки.';
export const CANDIDATES_HEADERS = [
  '№ з/п',
  'Прізвище, власне ім’я та по батькові',
  'Дата народження',
  'Посада',
  'Військове звання',
  'ВОС',
  'ТЦК, де перебуває на обліку',
];
const RELATIVE = [5, 24, 10, 18, 13, 8, 22];

export interface ReservationCandidatesInput {
  date: IsoDate;
  orgName: string;
  candidates: ReservationCandidate[];
  responsible: ResponsibleInfo | null;
}

/** The rows as printed (also checked by the tests). */
export function candidateRows(candidates: ReservationCandidate[]): string[][] {
  return candidates.map((c, i) => [
    String(i + 1),
    c.fullName,
    c.birthDate ? formatUa(c.birthDate) : '',
    c.position,
    c.rank,
    c.vos,
    c.tckName,
  ]);
}

export async function buildReservationCandidates(input: ReservationCandidatesInput): Promise<Buffer> {
  const total = RELATIVE.reduce((a, b) => a + b, 0);
  const widths = RELATIVE.map((w) => Math.floor((CONTENT_WIDTH.landscape * w) / total));
  const rows = candidateRows(input.candidates);
  return render(
    [
      section(
        [
          p(CANDIDATES_TITLE, { bold: true, align: 'center', size: 14 }),
          p(input.orgName, { align: 'center' }),
          p(`станом на ${formatUa(input.date)} р.`, { align: 'center' }),
          ...empty(1),
          p(CANDIDATES_NOTE, { size: 10, italics: true }),
          ...empty(1),
          rows.length
            ? table([CANDIDATES_HEADERS], rows, widths, { size: 10, headerSize: 10 })
            : p('Кандидатів немає: усі військовозобов’язані працівники заброньовані або мають відстрочку.'),
          ...empty(1),
          p(`Усього: ${rows.length}`),
          ...executor(input.responsible),
        ],
        true,
      ),
    ],
    CANDIDATES_TITLE,
  );
}
