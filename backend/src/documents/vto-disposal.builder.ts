/**
 * The notice to the TCK about vehicles that left the enterprise (sold, written off, handed over) — p. 15 of the
 * Regulation on the military transport duty, within 7 days. One cover letter on the letterhead of the enterprise with
 * the table of the vehicles, signed by the head (the style of the «Відомість ВТО» letter).
 */
import type { Table, Paragraph } from 'docx';
import type { Organization } from '../organization/organization.entity.js';
import type { Tck } from '../dictionaries/tck.entity.js';
import type { LetterheadSettings } from '../shared/interfaces/letterhead.interface.js';
import type { InventoryItem, ResponsibleInfo } from '../shared/interfaces/document.interface.js';
import type { LetterNumberDate } from '../shared/interfaces/letter.interface.js';
import type { VtoDisposalSnapshot } from '../shared/interfaces/vto.interface.js';
import { formatUa } from '../common/utils/dates.utils.js';
import { VTO_DISPOSAL_BASIS_LABELS } from '../vto/vto.constants.js';
import { CONTENT_WIDTH, empty, p, render, section, signature, table } from './docx-kit.js';
import { executor, letterTop } from './builders.js';
import { frozenOrg } from './vto.builder.js';
import { dash } from './utils/vto-format.utils.js';
import {
  VTO_DISPOSAL_BODY,
  VTO_DISPOSAL_HEADERS,
  VTO_DISPOSAL_NOTE,
  VTO_DISPOSAL_SUBJECT,
  VTO_DISPOSAL_WIDTHS,
} from './vto-disposal.constants.js';

/** What the document of a «Повідомлення про відчуження» letter is made of. */
export interface VtoDisposalDocumentInput {
  letter: LetterNumberDate;
  snapshot: VtoDisposalSnapshot;
  org: Organization;
  tck: Tck | null;
  letterhead: LetterheadSettings;
  /** The executor under the signature (as in the other letters); none — no line. */
  responsible?: ResponsibleInfo | null;
}

/** The rows of the table as printed: a dash in an empty cell. */
export function vtoDisposalRows(s: VtoDisposalSnapshot): string[][] {
  return s.vehicles.map((v, i) => [
    String(i + 1),
    dash(v.type),
    dash(v.brand),
    dash(v.plateNumber),
    v.manufactureYear ? String(v.manufactureYear) : dash(''),
    formatUa(v.disposedAt),
    v.basis ? VTO_DISPOSAL_BASIS_LABELS[v.basis] : dash(''),
    dash(v.disposedTo),
  ]);
}

/** The first paragraph: p. 15, the 7-day term and the enterprise (its short name, as frozen). */
export function vtoDisposalBody(s: VtoDisposalSnapshot): string {
  return VTO_DISPOSAL_BODY(s.org.shortName.trim() || s.org.fullName.trim() || 'підприємства');
}

function nodes(input: VtoDisposalDocumentInput): (Paragraph | Table)[] {
  const org = frozenOrg(input);
  const w = CONTENT_WIDTH.portrait;
  const justified = (t: string) => p(t, { align: 'justify', indent: 567 });
  const centered = new Set([0, 3, 4, 5]);
  return [
    ...letterTop(org, input.letter, input.tck, input.letterhead),
    ...empty(1),
    p(VTO_DISPOSAL_SUBJECT, { bold: true, italics: true }),
    ...empty(1),
    justified(vtoDisposalBody(input.snapshot)),
    ...empty(1),
    table(
      [VTO_DISPOSAL_HEADERS],
      vtoDisposalRows(input.snapshot).map((row) =>
        row.map((text, i) => ({ text, align: centered.has(i) ? ('center' as const) : ('left' as const) })),
      ),
      VTO_DISPOSAL_WIDTHS,
      { size: 10, headerSize: 10 },
    ),
    ...empty(1),
    justified(VTO_DISPOSAL_NOTE),
    ...empty(2),
    signature(org.headPosition, org.headName, [Math.round(w * 0.45), Math.round(w * 0.22), Math.round(w * 0.33)]),
    ...executor(input.responsible ?? null),
  ];
}

/** The document of the letter: one .docx (what is signed, frozen and sent). */
export async function buildVtoDisposalNotice(input: VtoDisposalDocumentInput): Promise<Buffer> {
  return render([section(nodes(input))], `Повідомлення про відчуження ${input.letter.number}`);
}

/** The item of the inventory (form 107): the letter itself, one copy; the sheets are left for the pen. */
export function vtoDisposalInventoryItems(letter: LetterNumberDate, snapshot: VtoDisposalSnapshot): InventoryItem[] {
  return [
    {
      name:
        `Лист від ${formatUa(letter.date)} р. № ${letter.number} про відчуження транспортних засобів і техніки ` +
        `(${snapshot.vehicles.length} од.)`,
      copies: 1,
    },
  ];
}
