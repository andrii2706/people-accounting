/**
 * «Опис справи»: the copies of the military registration documents kept in the case with the lists, list by list
 * (п. 37 of Procedure No. 1487), and — a case of its own — the copies of the people removed from the registration
 * (п. 38).
 */
import type { Paragraph, Table } from 'docx';
import { formatUa } from '../common/utils/dates.utils.js';
import {
  CASE_INVENTORY_EMPTY,
  CASE_INVENTORY_HEADERS,
  CASE_INVENTORY_LISTS_SUBJECT,
  CASE_INVENTORY_REMOVED_SUBJECT,
  CASE_INVENTORY_TITLE,
} from '../employees/files/employee-files.constants.js';
import type { CaseInventoryInput, CaseInventoryRow } from '../shared/interfaces/employee-file.interface.js';
import { CONTENT_WIDTH, empty, p, pageBreak, render, section, signature, table } from './docx-kit.js';

/** «Усього: осіб — 3, копій — 5». */
export function caseInventoryTotal(rows: CaseInventoryRow[]): string {
  const copies = rows.reduce((sum, r) => sum + r.copies, 0);
  return `Усього: осіб — ${rows.length}, копій — ${copies}`;
}

function inventoryTable(rows: CaseInventoryRow[]): (Paragraph | Table)[] {
  if (!rows.length) return [p(CASE_INVENTORY_EMPTY, { italics: true })];
  const w = CONTENT_WIDTH.portrait;
  const widths = [600, 3300, w - 600 - 3300 - 1000 - 1900, 1000, 1900];
  const body = rows.map((r, i) => [
    { text: String(i + 1), align: 'center' as const },
    r.fullName,
    r.documents,
    { text: String(r.copies), align: 'center' as const },
    r.note,
  ]);
  return [
    table([[...CASE_INVENTORY_HEADERS]], body, widths, { size: 10, headerSize: 10 }),
    p(caseInventoryTotal(rows), { spacingBefore: 120 }),
  ];
}

function heading(input: CaseInventoryInput, subject: string): Paragraph[] {
  return [
    p(input.org.fullName || input.org.shortName, { align: 'center', bold: true }),
    ...empty(1),
    p(CASE_INVENTORY_TITLE, { align: 'center', bold: true, size: 14 }),
    p(subject, { align: 'center' }),
    p(`станом на ${formatUa(input.date)}`, { align: 'center', spacingAfter: 240 }),
  ];
}

function signer(input: CaseInventoryInput): (Paragraph | Table)[] {
  const r = input.responsible;
  return [...empty(2), signature(r?.position ?? '', r?.fullName ?? '')];
}

export async function buildCaseInventory(input: CaseInventoryInput): Promise<Buffer> {
  const lists = input.groups.flatMap((g, i) => [
    p(g.title, { bold: true, spacingBefore: i ? 240 : 0, spacingAfter: 120, keepNext: true }),
    ...inventoryTable(g.rows),
  ]);
  return render(
    [
      section([
        ...heading(input, CASE_INVENTORY_LISTS_SUBJECT),
        ...(lists.length ? lists : [p(CASE_INVENTORY_EMPTY, { italics: true })]),
        ...signer(input),
        pageBreak(),
        ...heading(input, CASE_INVENTORY_REMOVED_SUBJECT),
        ...inventoryTable(input.removed),
        ...signer(input),
      ]),
    ],
    'Опис справи — копії військово-облікових документів',
  );
}
