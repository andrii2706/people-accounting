/**
 * The military transport duty statement (Annex 1 to the Regulation approved by CMU resolution No. 1921 of 28.12.2000)
 * and its cover letter — laid out as the customer's sample (docs/superpowers/specs/2026-12-10-vto-form-reference.md).
 */
import {
  BorderStyle,
  HeightRule,
  type ISectionOptions,
  type Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextDirection,
  VerticalAlign,
  WidthType,
} from 'docx';
import type { Organization } from '../organization/organization.entity.js';
import type { Tck } from '../dictionaries/tck.entity.js';
import type { LetterheadSettings } from '../shared/interfaces/letterhead.interface.js';
import type { InventoryItem, ResponsibleInfo, TextOpts } from '../shared/interfaces/document.interface.js';
import type { LetterNumberDate } from '../shared/interfaces/letter.interface.js';
import type {
  VtoContainerCounts,
  VtoRepairRow,
  VtoStatementSnapshot,
  VtoStatementVehicle,
} from '../shared/interfaces/vto.interface.js';
import type { IsoDate } from '../shared/interfaces/common.interface.js';
import { formatUa } from '../common/utils/dates.utils.js';
import { documentHeadName } from '../legal-entities/utils/registry.utils.js';
import { A4, CONTENT_WIDTH, empty, hint, p, render, run, section, signature, twoColumns } from './docx-kit.js';
import { executor, letterTop } from './builders.js';
import { letterheadContent, letterheadHeight } from './utils/letterhead.utils.js';
import { lineHeight, textLines } from './utils/page-estimate.utils.js';
import {
  type FlowBlock,
  type Grid,
  type GridCell,
  GRID_PADDING_X,
  GRID_PADDING_Y,
  bodyHeights,
  flowPages,
  gridColumns,
  headerHeights,
} from './utils/vto-layout.utils.js';
import {
  countOrDash,
  dash,
  formatUaLongPadded,
  initialsAndSurname,
  orgLocation,
  orgShortForm,
  residualValue,
  vtoDateParts,
} from './utils/vto-format.utils.js';
import {
  VTO_ALERT_PHONE_HINT,
  VTO_CONTACT_HEADERS,
  VTO_CONTACT_ROLES,
  VTO_CONTAINER_HEADERS,
  VTO_DASH,
  VTO_EMPTY_VEHICLE_ROWS,
  VTO_LETTER_BODY,
  VTO_LETTER_SUBJECT,
  VTO_NOTE_PARTS,
  VTO_NO_DRIVERS,
  VTO_NO_GARAGE,
  VTO_PERSON_GROUP_HEADER,
  VTO_PERSON_HEADERS,
  VTO_REPAIR_HEADERS,
  VTO_SECTIONS,
  VTO_SIGN_HINTS,
  VTO_STATEMENT_SUBJECT,
  VTO_VEHICLE_HEADERS,
} from './vto.constants.js';

/** What the documents of a «Відомість ВТО» letter are made of. */
export interface VtoDocumentInput {
  letter: LetterNumberDate;
  snapshot: VtoStatementSnapshot;
  org: Organization;
  tck: Tck | null;
  letterhead: LetterheadSettings;
  /** The executor under the signature of the cover letter (as in the other letters); none — no line. */
  responsible?: ResponsibleInfo | null;
}

// The statement: A4 with narrow margins — sections 1–4 on portrait pages, sections 5–7 and the signature on landscape
// ones, so that the 12 columns of section 5 have room

const STATEMENT_MARGINS = { top: 850, bottom: 850, left: 1134, right: 567 };
/** The content area of a page of the statement (twips). */
interface StatementPage {
  width: number;
  height: number;
}
const PORTRAIT: StatementPage = {
  width: A4.width - STATEMENT_MARGINS.left - STATEMENT_MARGINS.right,
  height: A4.height - STATEMENT_MARGINS.top - STATEMENT_MARGINS.bottom,
};
const LANDSCAPE: StatementPage = {
  width: A4.height - STATEMENT_MARGINS.left - STATEMENT_MARGINS.right,
  height: A4.width - STATEMENT_MARGINS.top - STATEMENT_MARGINS.bottom,
};
/** Points: the text, the tables, the captions under the fields. */
const TEXT_SIZE = 12;
const TABLE_SIZE = 9;
const HINT_SIZE = 8;

/** A part of the document with the height it takes (twips) — the same model for the .docx and for its pages. */
type Block = { node: Paragraph | Table; height: number; keepNext?: boolean } | { grid: Grid };

const textHeight = (text: string, size: number, width: number) => textLines(text, size, width) * lineHeight(size);

function line(text: string, opts: TextOpts = {}, width = PORTRAIT.width): Block {
  const size = opts.size ?? TEXT_SIZE;
  const spacing = (opts.spacingBefore ?? 0) + (opts.spacingAfter ?? 0);
  return {
    node: p(text, opts),
    height: textHeight(text, size, width - (opts.indent ?? 0)) + spacing,
    keepNext: opts.keepNext,
  };
}

/** «1. Найменування … » followed by the value, underlined as written into the blank of the form. */
function field(label: string, value: string): Block {
  const text = `${label} ${value}`;
  return {
    node: p([run(`${label} `), run(value, { underline: true })], { spacingAfter: 60 }),
    height: textHeight(text, TEXT_SIZE, PORTRAIT.width) + 60,
  };
}

/** «_09_ _грудня_ 20_26_ р.» — the date of the form with the written parts underlined. */
function dateRuns(date: IsoDate, prefix = ''): ReturnType<typeof run>[] {
  const d = vtoDateParts(date);
  return [
    ...(prefix ? [run(prefix)] : []),
    run(d.day, { underline: true }),
    run(' '),
    run(d.month, { underline: true }),
    run(' 20'),
    run(d.year2, { underline: true }),
    run(' р.'),
  ];
}

const THIN = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

/** A statement table: merged header cells, rotated headers of narrow columns, rows that never split. */
function gridTable(grid: Grid): Table {
  const heights = headerHeights(grid);
  const starts = gridColumns([...grid.header, ...grid.body], grid.widths.length);
  const mkRow = (cells: GridCell[], r: number, isHeader: boolean) =>
    new TableRow({
      tableHeader: isHeader,
      cantSplit: true,
      height: isHeader ? { value: heights[r], rule: HeightRule.ATLEAST } : undefined,
      children: cells.map((c, i) => {
        const start = starts[isHeader ? r : grid.header.length + r][i];
        const width = grid.widths.slice(start, start + (c.colSpan ?? 1)).reduce((a, b) => a + b, 0);
        return new TableCell({
          children: [
            p(c.text, {
              size: isHeader ? grid.headerSize : grid.size,
              bold: c.bold,
              align: c.align ?? (isHeader ? 'center' : 'left'),
            }),
          ],
          width: { size: width, type: WidthType.DXA },
          columnSpan: c.colSpan,
          rowSpan: c.rowSpan,
          textDirection: c.rotate ? TextDirection.BOTTOM_TO_TOP_LEFT_TO_RIGHT : undefined,
          verticalAlign: isHeader ? VerticalAlign.CENTER : VerticalAlign.TOP,
          margins: {
            top: GRID_PADDING_Y / 2,
            bottom: GRID_PADDING_Y / 2,
            left: GRID_PADDING_X / 2,
            right: GRID_PADDING_X / 2,
          },
        });
      }),
    });
  return new Table({
    rows: [...grid.header.map((c, r) => mkRow(c, r, true)), ...grid.body.map((c, r) => mkRow(c, r, false))],
    width: { size: grid.widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: grid.widths,
    layout: TableLayoutType.FIXED,
    borders: { top: THIN, bottom: THIN, left: THIN, right: THIN, insideHorizontal: THIN, insideVertical: THIN },
  });
}

/** Relative widths → twips over the width of the page (the last column takes the rest). */
function widthsOf(relative: number[], page: StatementPage): number[] {
  const total = relative.reduce((a, b) => a + b, 0);
  const widths = relative.map((w) => Math.floor((page.width * w) / total));
  widths[widths.length - 1] += page.width - widths.reduce((a, b) => a + b, 0);
  return widths;
}

const center = (text: string): GridCell => ({ text, align: 'center' });

function contactsGrid(s: VtoStatementSnapshot): Grid {
  return {
    widths: widthsOf([2350, 2300, 1500, 2550, 1500], PORTRAIT),
    headerSize: TABLE_SIZE,
    size: TABLE_SIZE,
    header: [VTO_CONTACT_HEADERS.map((text) => ({ text }))],
    body: VTO_CONTACT_ROLES.map(({ role, label }) => {
      const c = s.contacts.find((x) => x.role === role);
      return [
        { text: c?.position?.trim() || label },
        { text: dash(c?.fullName) },
        center(dash(c?.officePhone)),
        { text: dash(c?.address) },
        center(dash(c?.mobilePhone)),
      ];
    }),
  };
}

function vehicleRow(v: VtoStatementVehicle, n: number): GridCell[] {
  const person = v.person;
  return [
    center(String(n)),
    { text: dash(v.type) },
    { text: dash(v.brand) },
    center(dash(v.plateNumber)),
    { text: dash(v.technicalCondition) },
    center(v.manufactureYear ? String(v.manufactureYear) : VTO_DASH),
    center(residualValue(v.residualValue)),
    { text: dash(person?.fullName) },
    center(dash(person?.birthYear)),
    center(dash(person?.vos)),
    { text: dash(person?.rank) },
    { text: dash(person?.address) },
  ];
}

function vehiclesGrid(s: VtoStatementSnapshot): Grid {
  const columns = VTO_VEHICLE_HEADERS.length + VTO_PERSON_HEADERS.length;
  // narrow columns with long headers are written bottom-to-top, as in the printed forms
  const rotated = new Set([0, 5, 6, 8, 9]);
  const dashes = Array.from({ length: VTO_EMPTY_VEHICLE_ROWS }, () =>
    Array.from({ length: columns }, () => center(VTO_DASH)),
  );
  return {
    widths: widthsOf([400, 1000, 1000, 1060, 950, 500, 640, 1250, 500, 680, 930, 1295], LANDSCAPE),
    headerSize: TABLE_SIZE,
    size: TABLE_SIZE,
    header: [
      [
        ...VTO_VEHICLE_HEADERS.map((text, i) => ({ text, rowSpan: 2, rotate: rotated.has(i) })),
        { text: VTO_PERSON_GROUP_HEADER, colSpan: VTO_PERSON_HEADERS.length },
      ],
      VTO_PERSON_HEADERS.map((text, i) => ({ text, rotate: rotated.has(VTO_VEHICLE_HEADERS.length + i) })),
    ],
    body: s.vehicles.length ? s.vehicles.map((v, i) => vehicleRow(v, i + 1)) : dashes,
  };
}

function containerRow(label: string, c: VtoContainerCounts): GridCell[] {
  const barrels = [c.barrels100to150, c.barrels200to250, c.barrels300to350, c.barrels400to500];
  const total = barrels.reduce((a, b) => a + (b || 0), 0);
  return [
    { text: label },
    ...[...barrels, total].map((n) => center(countOrDash(n))),
    center(countOrDash(c.canisters)),
    center(countOrDash(c.handPumps)),
  ];
}

function containersGrid(s: VtoStatementSnapshot): Grid {
  const h = VTO_CONTAINER_HEADERS;
  return {
    widths: widthsOf([1800, 1000, 1000, 1000, 1000, 1000, 1400, 2005], LANDSCAPE),
    headerSize: TABLE_SIZE,
    size: TABLE_SIZE,
    header: [
      [
        { text: h.sign, rowSpan: 2 },
        { text: h.barrels, colSpan: h.barrelSizes.length },
        { text: h.canisters, rowSpan: 2 },
        { text: h.pumps, rowSpan: 2 },
      ],
      h.barrelSizes.map((text) => ({ text })),
    ],
    body: [containerRow(h.available, s.containers.available), containerRow(h.assigned, s.containers.assigned)],
  };
}

/** A row of section 7 that says something: a specialization or a capability. */
const isRepairRow = (r: VtoRepairRow) =>
  !!r.specialization?.trim() ||
  [r.vehiclesCapital, r.vehiclesMedium, r.engines, r.units, r.tires, r.repairPlaces].some((n) => n > 0);

function repairsGrid(s: VtoStatementSnapshot): Grid {
  const h = VTO_REPAIR_HEADERS;
  const rows = s.repairs.filter(isRepairRow);
  return {
    widths: widthsOf([2205, 1200, 1200, 1100, 1100, 1100, 2300], LANDSCAPE),
    headerSize: TABLE_SIZE,
    size: TABLE_SIZE,
    header: [
      [
        { text: h.specialization, rowSpan: 3 },
        { text: h.capacity, colSpan: 5 },
        { text: h.places, rowSpan: 3 },
      ],
      [
        { text: h.vehicles, colSpan: 2 },
        { text: h.engines, rowSpan: 2 },
        { text: h.units, rowSpan: 2 },
        { text: h.tires, rowSpan: 2 },
      ],
      [{ text: h.capital }, { text: h.medium }],
    ],
    body: rows.length
      ? rows.map((r) => [
          { text: dash(r.specialization) },
          ...[r.vehiclesCapital, r.vehiclesMedium, r.engines, r.units, r.tires, r.repairPlaces].map((n) =>
            center(countOrDash(n)),
          ),
        ])
      : [Array.from({ length: 7 }, () => center(VTO_DASH))],
  };
}

/** The signature of the head under the statement: position — (signature) — initials and surname, captions under. */
function statementSignature(s: VtoStatementSnapshot, page: StatementPage): Block {
  const w = page.width;
  const widths = [Math.round(w * 0.42), Math.round(w * 0.24)];
  widths.push(w - widths[0] - widths[1]);
  const position = s.org.headPosition.trim();
  const name = initialsAndSurname(s.org.headName);
  const cell = (children: Paragraph[], width: number) =>
    new TableCell({ children, width: { size: width, type: WidthType.DXA }, verticalAlign: VerticalAlign.BOTTOM });
  const node = new Table({
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          cell(
            [
              p(position ? [run(position, { underline: true })] : '______________________'),
              hint(VTO_SIGN_HINTS.position, 'left'),
            ],
            widths[0],
          ),
          cell([p('______________', { align: 'center' }), hint(VTO_SIGN_HINTS.signature)], widths[1]),
          cell(
            [
              p(name ? [run(name, { underline: true })] : '______________________', { align: 'center' }),
              hint(VTO_SIGN_HINTS.name),
            ],
            widths[2],
          ),
        ],
      }),
    ],
    width: { size: w, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
  });
  const height = Math.max(textHeight(position, TEXT_SIZE, widths[0]), lineHeight(TEXT_SIZE)) + lineHeight(HINT_SIZE);
  return { node, height };
}

/** A part of the statement on pages of one orientation. */
interface StatementPart {
  page: StatementPage;
  landscape: boolean;
  blocks: Block[];
}

/**
 * The statement (Annex 1) as blocks: the .docx is made of them, and its pages are counted from them. Sections 1–4
 * go on portrait pages; sections 5–7, the drivers and the signature — on landscape ones.
 */
function statementParts(s: VtoStatementSnapshot, signedOn: IsoDate): StatementPart[] {
  return [
    { page: PORTRAIT, landscape: false, blocks: headBlocks(s) },
    { page: LANDSCAPE, landscape: true, blocks: tableBlocks(s, signedOn) },
  ];
}

/** The header of the form, sections 1–4 and the alert phone. */
function headBlocks(s: VtoStatementSnapshot): Block[] {
  const w = PORTRAIT.width;
  const annexWidth = 2600;
  const half = Math.round(w / 2);
  return [
    {
      node: twoColumns(
        [p('')],
        [p('Додаток 1', { size: 10 }), p('до Положення', { size: 10 })],
        [w - annexWidth, annexWidth],
      ),
      height: 2 * lineHeight(10),
    },
    line(''),
    {
      node: twoColumns([p('')], [p(dash(s.tckName), { underline: true })], [w - half, half]),
      height: textHeight(dash(s.tckName), TEXT_SIZE, half),
    },
    line(''),
    line('ВІДОМІСТЬ', { bold: true, align: 'center', size: 14 }),
    line(`${VTO_STATEMENT_SUBJECT},`, { align: 'center' }),
    {
      node: p(dateRuns(s.reportDate, 'станом на '), { align: 'center', spacingAfter: 200 }),
      height: lineHeight(12) + 200,
    },
    field(VTO_SECTIONS.name, dash(s.org.fullName)),
    field(VTO_SECTIONS.ownership, dash(s.ownershipForm)),
    field(VTO_SECTIONS.location, dash(orgLocation(s.org))),
    field(VTO_SECTIONS.garage, s.garageLocation.trim() || VTO_NO_GARAGE),
    line('', { size: 6 }),
    { grid: contactsGrid(s) },
    line(dash(s.alertPhone), { align: 'center', underline: true, spacingBefore: 120 }),
    line(VTO_ALERT_PHONE_HINT, { size: HINT_SIZE, italics: true, align: 'center', spacingAfter: 120 }),
  ];
}

/** Sections 5–7, the drivers, the signature and the date. */
function tableBlocks(s: VtoStatementSnapshot, signedOn: IsoDate): Block[] {
  const w = LANDSCAPE.width;
  const liable = s.driversTotal ? countOrDash(s.driversLiable) : VTO_DASH;
  const total = s.driversTotal ? String(s.driversTotal) : VTO_NO_DRIVERS;
  return [
    line(VTO_SECTIONS.vehicles, { spacingAfter: 60, keepNext: true }, w),
    { grid: vehiclesGrid(s) },
    line(VTO_SECTIONS.containers, { spacingBefore: 160, spacingAfter: 60, keepNext: true }, w),
    { grid: containersGrid(s) },
    line(VTO_SECTIONS.repairs, { spacingBefore: 160, spacingAfter: 60, keepNext: true }, w),
    { grid: repairsGrid(s) },
    line(VTO_SECTIONS.drivers, { spacingBefore: 160 }, w),
    {
      node: p([
        run('усього '),
        run(` ${total} `, { underline: true }),
        run(', з них військовозобов’язаних '),
        run(` ${liable} `, { underline: true }),
        run('.'),
      ]),
      height: lineHeight(TEXT_SIZE),
    },
    line('', {}, w),
    line('', {}, w),
    statementSignature(s, LANDSCAPE),
    line('', {}, w),
    line('М.П.', {}, w),
    line('', {}, w),
    { node: p(dateRuns(signedOn)), height: lineHeight(TEXT_SIZE) },
  ];
}

const isGrid = (b: Block): b is { grid: Grid } => 'grid' in b;

/** The statement as .docx sections: each part from a new page of its own orientation. */
function statementSections(s: VtoStatementSnapshot, signedOn: IsoDate): ISectionOptions[] {
  return statementParts(s, signedOn).map((part) => {
    const nodes = part.blocks.flatMap((b) =>
      // Word needs a paragraph between two tables; a table is followed by a 1 pt one
      isGrid(b) ? [gridTable(b.grid), p('', { size: 1 })] : [b.node],
    );
    return section(nodes, part.landscape, STATEMENT_MARGINS);
  });
}

/** The sheets the statement takes (one-sided printing) — counted like Word lays it out, each part from a new page. */
export function vtoStatementSheets(snapshot: VtoStatementSnapshot, signedOn: IsoDate = snapshot.reportDate): number {
  return statementParts(snapshot, signedOn).reduce((sheets, part) => {
    const flow: FlowBlock[] = part.blocks.map((b) =>
      isGrid(b)
        ? { header: headerHeights(b.grid), rows: bodyHeights(b.grid) }
        : { height: b.height, keepNext: b.keepNext },
    );
    return sheets + flowPages(flow, part.page.height);
  }, 0);
}

// The cover letter

/**
 * «Додатково повідомляємо, що станом на … року Товариство не володіє транспортними засобами, …» — only the parts
 * that are true: no vehicles, no repair base, no drivers liable for military service; none true — no sentence.
 */
export function vtoAdditionalNote(s: VtoStatementSnapshot): string {
  const form = orgShortForm(s.org.fullName);
  const owns = [
    ...(s.vehicles.length ? [] : [VTO_NOTE_PARTS.noVehicles]),
    ...(s.repairs.some(isRepairRow) ? [] : [VTO_NOTE_PARTS.noRepairBase]),
  ];
  const parts = [
    ...owns.map((part, i) => (i === 0 ? `${form.nominative} ${part}` : part)),
    ...(s.driversLiable ? [] : [VTO_NOTE_PARTS.noLiableDrivers(form.genitive)]),
  ];
  if (!parts.length) return '';
  return `Додатково повідомляємо, що станом на ${formatUaLongPadded(s.reportDate)} року ${parts.join(', ')}.`;
}

/** «1. Відомість … станом на 09 грудня 2026 року на 2 арк. в 1 прим.» */
function attachmentLine(s: VtoStatementSnapshot, sheets: number): string {
  return `1. Відомість ${VTO_STATEMENT_SUBJECT} станом на ${formatUaLongPadded(s.reportDate)} року на ${sheets} арк. в 1 прим.`;
}

/** The requisites of the letter: the organization with the fields frozen in the statement (or in the notice). */
export function frozenOrg(input: { org: Organization; snapshot: Pick<VtoStatementSnapshot, 'org'> }): Organization {
  const o = input.snapshot.org;
  return {
    ...input.org,
    fullName: o.fullName || input.org.fullName,
    shortName: o.shortName || input.org.shortName,
    edrpou: o.edrpou || input.org.edrpou,
    address: o.address || input.org.address,
    postalCode: o.postalCode || input.org.postalCode,
    headPosition: o.headPosition || input.org.headPosition,
    headName: documentHeadName(o.headName) || input.org.headName,
  };
}

function coverText(input: VtoDocumentInput) {
  const s = input.snapshot;
  return {
    note: vtoAdditionalNote(s),
    attachment: attachmentLine(s, vtoStatementSheets(s, input.letter.date)),
  };
}

function coverNodes(input: VtoDocumentInput): (Paragraph | Table)[] {
  const org = frozenOrg(input);
  const w = CONTENT_WIDTH.portrait;
  const text = coverText(input);
  const justified = (t: string) => p(t, { align: 'justify', indent: 567 });
  return [
    ...letterTop(org, input.letter, input.tck, input.letterhead),
    ...empty(1),
    p(VTO_LETTER_SUBJECT, { bold: true, italics: true }),
    ...empty(1),
    justified(VTO_LETTER_BODY),
    ...(text.note ? [justified(text.note)] : []),
    ...empty(1),
    p('Додатки:', { bold: true }),
    p(text.attachment, { indent: 567 }),
    ...empty(2),
    signature(org.headPosition, org.headName, [Math.round(w * 0.45), Math.round(w * 0.22), Math.round(w * 0.33)]),
    ...executor(input.responsible ?? null),
  ];
}

/** The sheets of the cover letter (portrait, 12 pt) — for its line in the inventory. */
export function vtoCoverSheets(input: VtoDocumentInput): number {
  const w = CONTENT_WIDTH.portrait;
  const text = coverText(input);
  const h = (t: string, width = w) => ({ height: textHeight(t, 12, width) });
  const blank = h('');
  const addressee = 1 + textLines(input.tck?.address ?? '', 12, w / 2);
  const head = input.letterhead;
  const top = head?.enabled
    ? [
        { height: letterheadHeight(letterheadContent(frozenOrg(input), head), head, w) },
        blank,
        { height: Math.max(2, addressee) * lineHeight(12) },
      ]
    : [{ height: Math.max(4, addressee) * lineHeight(12) }, blank, h('Вих. №'), h('від')];
  return flowPages(
    [
      ...top,
      blank,
      h(VTO_LETTER_SUBJECT),
      blank,
      h(VTO_LETTER_BODY, w - 567),
      ...(text.note ? [h(text.note, w - 567)] : []),
      blank,
      h('Додатки:'),
      h(text.attachment, w - 567),
      blank,
      blank,
      { height: lineHeight(12) + lineHeight(8) },
      ...(input.responsible ? [blank, blank, { height: lineHeight(9) }] : []),
    ],
    A4.height - 2 * 1134,
  );
}

/**
 * The document of the letter: the cover letter, then — from a new page — the statement (Annex 1 to the Regulation on
 * the military transport duty), one .docx.
 */
export async function buildVtoDocument(input: VtoDocumentInput): Promise<Buffer> {
  return render(
    [section(coverNodes(input)), ...statementSections(input.snapshot, input.letter.date)],
    `Відомість ВТО ${input.letter.number}`,
  );
}

/** The statement alone (Annex 1) — for printing / preview. */
export async function buildVtoStatement(input: VtoDocumentInput): Promise<Buffer> {
  return render(
    statementSections(input.snapshot, input.letter.date),
    `Відомість ВТО станом на ${formatUa(input.snapshot.reportDate)}`,
  );
}

/**
 * The items of the inventory (form 107): the cover letter and the statement, one copy each. The sheets of the
 * statement are counted from the snapshot; those of the cover letter — when its input is given, otherwise left for
 * the pen.
 */
export function vtoInventoryItems(
  letter: LetterNumberDate,
  snapshot: VtoStatementSnapshot,
  cover?: Omit<VtoDocumentInput, 'letter' | 'snapshot'>,
): InventoryItem[] {
  return [
    {
      name:
        `Лист від ${formatUa(letter.date)} р. № ${letter.number} щодо подання відомості про наявність і технічний ` +
        'стан транспортних засобів і техніки',
      copies: 1,
      sheets: cover ? String(vtoCoverSheets({ ...cover, letter, snapshot })) : '',
    },
    {
      name: `Відомість ${VTO_STATEMENT_SUBJECT} станом на ${formatUa(snapshot.reportDate)} р.`,
      copies: 1,
      sheets: String(vtoStatementSheets(snapshot, letter.date)),
    },
  ];
}
