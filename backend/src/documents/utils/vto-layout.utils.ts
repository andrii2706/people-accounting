/**
 * Layout of the tables of the military transport duty statement: header cells merged across columns and rows, some
 * of them written bottom-to-top (narrow columns), and the estimate of the pages the statement takes.
 */
import { CHAR_WIDTH_EM, lineHeight, rowHeight, textLines } from './page-estimate.utils.js';

/** A cell of a statement table. */
export interface GridCell {
  text: string;
  colSpan?: number;
  rowSpan?: number;
  /** Written bottom-to-top (a narrow column with a long header). */
  rotate?: boolean;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
}

/** A table: the widths of its columns (twips), the header rows (repeated on every page) and the body rows. */
export interface Grid {
  widths: number[];
  header: GridCell[][];
  body: GridCell[][];
  /** Font size of the header and of the body, points. */
  headerSize: number;
  size: number;
}

/** Cell margins of the statement tables: left + right, top + bottom (twips). */
export const GRID_PADDING_X = 80;
export const GRID_PADDING_Y = 60;
/** A little room so that Word does not need more than estimated. */
const SLACK = 1.15;

/** The first column of each cell of each row, taking the cells merged from the rows above into account. */
export function gridColumns(rows: GridCell[][], columns: number): number[][] {
  const covered = Array.from({ length: columns }, () => 0);
  return rows.map((cells) => {
    let col = 0;
    const starts: number[] = [];
    const skip = () => {
      while (col < columns && covered[col] > 0) {
        covered[col]--;
        col++;
      }
    };
    for (const cell of cells) {
      skip();
      starts.push(col);
      const span = cell.colSpan ?? 1;
      for (let i = col; i < col + span; i++) covered[i] = (cell.rowSpan ?? 1) - 1;
      col += span;
    }
    for (; col < columns; col++) if (covered[col] > 0) covered[col]--;
    return starts;
  });
}

const spanWidth = (widths: number[], start: number, span = 1) =>
  widths.slice(start, start + span).reduce((a, b) => a + b, 0);

/** The height (twips) of a text written bottom-to-top in a column of this width: the length of its longest line. */
export function rotatedHeight(text: string, size: number, width: number): number {
  const lines = Math.max(1, Math.floor((width - GRID_PADDING_X) / lineHeight(size)));
  const charWidth = size * 20 * CHAR_WIDTH_EM;
  let length = Math.max(...text.split(/\s+/).map((w) => w.length)) * charWidth;
  while (textLines(text, size, length) > lines) length += charWidth;
  return Math.ceil(length * SLACK) + GRID_PADDING_Y;
}

/** The height (twips) of a horizontal text in a column of this width. */
function flatHeight(text: string, size: number, width: number): number {
  return textLines(text, size, Math.max(1, width - GRID_PADDING_X)) * lineHeight(size) + GRID_PADDING_Y;
}

/**
 * The minimal heights of the header rows (twips): every row is as high as its tallest single-row cell; a cell merged
 * over several rows (a rotated one is as high as its text is long) adds what it lacks to the last of its rows.
 */
export function headerHeights(grid: Grid): number[] {
  const starts = gridColumns(grid.header, grid.widths.length);
  const cellHeight = (cell: GridCell, start: number) => {
    const width = spanWidth(grid.widths, start, cell.colSpan);
    return cell.rotate
      ? rotatedHeight(cell.text, grid.headerSize, width)
      : flatHeight(cell.text, grid.headerSize, width);
  };
  const heights = grid.header.map((cells, r) =>
    Math.max(0, ...cells.map((c, i) => ((c.rowSpan ?? 1) === 1 ? cellHeight(c, starts[r][i]) : 0))),
  );
  grid.header.forEach((cells, r) =>
    cells.forEach((c, i) => {
      const span = c.rowSpan ?? 1;
      if (span === 1) return;
      const last = Math.min(grid.header.length, r + span) - 1;
      const have = heights.slice(r, last + 1).reduce((a, b) => a + b, 0);
      const need = cellHeight(c, starts[r][i]);
      if (need > have) heights[last] += need - have;
    }),
  );
  return heights.map(Math.ceil);
}

/** The heights of the body rows (twips). */
export function bodyHeights(grid: Grid): number[] {
  return grid.body.map((row) =>
    rowHeight(
      row.map((c) => ({ text: c.text, size: grid.size, colSpan: c.colSpan })),
      grid.widths,
    ),
  );
}

/**
 * A block of the flow: a paragraph (its height; kept on the page of the next block, like a heading) or a table (its
 * repeated header and its unsplittable rows).
 */
export type FlowBlock = { height: number; keepNext?: boolean } | { header: number[]; rows: number[] };

/** Pages a flow of paragraphs and tables takes on pages of this height (a row never splits, a header repeats). */
export function flowPages(blocks: FlowBlock[], pageHeight: number): number {
  let pages = 1;
  let y = 0;
  // the paragraphs kept with what follows them: they move to the next page together
  let carried = 0;
  const place = (h: number, repeat = 0) => {
    if (y + h > pageHeight && y > repeat) {
      pages++;
      y = repeat;
    }
    y += h;
  };
  for (const block of blocks) {
    if ('height' in block) {
      if (block.keepNext) {
        carried += block.height;
        continue;
      }
      place(carried + block.height);
      carried = 0;
      continue;
    }
    const header = block.header.reduce((a, b) => a + b, 0);
    // the header goes to the next page together with the first row
    place(carried + header + (block.rows[0] ?? 0));
    carried = 0;
    for (const row of block.rows.slice(1)) place(row, header);
  }
  if (carried) place(carried);
  return pages;
}
