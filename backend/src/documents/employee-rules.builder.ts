/**
 * The rules of military registration (Annex 2 to Procedure No. 1487) to hand to an employee and the sheet where the
 * employees sign that they were acquainted with them (п. 34: «під особистий підпис»).
 */
import { formatUa } from '../common/utils/dates.utils.js';
import { MILITARY_RULES_TEXT } from '../employees/rules/employee-rules.constants.js';
import type { RulesSheetInput } from '../shared/interfaces/employee-rules.interface.js';
import { CONTENT_WIDTH, empty, p, render, section, table } from './docx-kit.js';

export const RULES_DOCUMENT_TITLE = 'Правила військового обліку';
export const RULES_SHEET_TITLE = 'АРКУШ ОЗНАЙОМЛЕННЯ';
export const RULES_SHEET_SUBJECT =
  'з Правилами військового обліку призовників, військовозобов’язаних та резервістів (додаток 2 до Порядку організації та ведення військового обліку призовників, військовозобов’язаних та резервістів, затвердженого постановою Кабінету Міністрів України від 30 грудня 2022 р. № 1487)';
export const RULES_SHEET_HEADERS = ['№', 'ПІБ', 'Дата ознайомлення', 'Підпис'] as const;

/** The text of Annex 2 line by line, as printed. */
export function militaryRulesLines(): string[] {
  return MILITARY_RULES_TEXT.paragraphs.flatMap((paragraph) => [paragraph.text, ...paragraph.items]);
}

export async function buildMilitaryRules(): Promise<Buffer> {
  const body = MILITARY_RULES_TEXT.paragraphs.flatMap((paragraph) => [
    p(paragraph.text, { align: 'justify', indent: 709, spacingAfter: paragraph.items.length ? 0 : 120 }),
    ...paragraph.items.map((item, i) =>
      p(item, { align: 'justify', indent: 709, spacingAfter: i === paragraph.items.length - 1 ? 120 : 0 }),
    ),
  ]);
  return render(
    [
      section([
        p(MILITARY_RULES_TEXT.annex, { align: 'right', size: 10 }),
        ...empty(1),
        p(MILITARY_RULES_TEXT.title, { align: 'center', bold: true, size: 14, spacingAfter: 240 }),
        ...body,
      ]),
    ],
    RULES_DOCUMENT_TITLE,
  );
}

/** «№ | ПІБ | Дата ознайомлення | Підпис» — the date printed when it is already known, otherwise written by hand. */
export async function buildRulesSheet(input: RulesSheetInput): Promise<Buffer> {
  const w = CONTENT_WIDTH.portrait;
  const widths = [600, w - 600 - 2000 - 2200, 2000, 2200];
  const rows = input.rows.map((r, i) => [
    { text: String(i + 1), align: 'center' as const },
    r.fullName,
    { text: r.acknowledgedAt ? formatUa(r.acknowledgedAt) : '', align: 'center' as const },
    '',
  ]);
  return render(
    [
      section([
        p(input.org.fullName || input.org.shortName, { align: 'center', bold: true }),
        ...empty(1),
        p(RULES_SHEET_TITLE, { align: 'center', bold: true, size: 14 }),
        p(RULES_SHEET_SUBJECT, { align: 'center', spacingAfter: 120 }),
        p(`Сформовано ${formatUa(input.date)}`, { align: 'right', size: 10, spacingAfter: 120 }),
        table([[...RULES_SHEET_HEADERS]], rows, widths, { size: 11, headerSize: 11 }),
      ]),
    ],
    `${RULES_SHEET_TITLE} з правилами військового обліку`,
  );
}
