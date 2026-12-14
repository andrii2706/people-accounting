import type { DutyCategory } from '../../../shared/interfaces/dictionary.interface.js';
import type {
  LayoutRow,
  ListColumnKey,
  ListGrouping,
  ListLayout,
  ListLayoutGroup,
  ListSectionSettings,
  ListSort,
  ListTemplateGroup,
  ListTemplateRow,
} from '../../../shared/interfaces/list-settings.interface.js';
import {
  GROUP_CATEGORY_TITLES,
  GROUP_TITLE_SEPARATOR,
  GROUP_WITHOUT_DEPARTMENT,
  GROUP_WITHOUT_TCK,
  LIST_COLUMN_KEYS,
} from '../lists.constants.js';

import { rankSeniority } from '../../../military/ranks.js';

const COLUMN_INDEX = new Map(LIST_COLUMN_KEYS.map((k, i) => [k, i]));
const CATEGORY_ORDER: DutyCategory[] = ['LIABLE', 'RESERVIST', 'CONSCRIPT'];
const FULL_NAME = COLUMN_INDEX.get('fullName')!;
const TCK = COLUMN_INDEX.get('tck')!;

const byName = (a: LayoutRow, b: LayoutRow) => a.cells[FULL_NAME].localeCompare(b.cells[FULL_NAME], 'uk');

/** The seniority of the row's rank; -1 — no rank (goes last). */
const rankOrderOf = (r: LayoutRow) =>
  (r.meta.rankOrder !== undefined ? r.meta.rankOrder : rankSeniority(r.meta.rankCode)) ?? -1;

const COMPARE: Record<ListSort, (a: LayoutRow, b: LayoutRow) => number> = {
  NAME: byName,
  // the higher rank first (by seniority: an old title with its equivalent); no rank — at the end
  RANK: (a, b) => rankOrderOf(b) - rankOrderOf(a),
  // the older first; without a date — at the end
  BIRTH_DATE: (a, b) => (a.meta.birthDate ?? '9999').localeCompare(b.meta.birthDate ?? '9999'),
};

/** The criteria one after another (a tie falls through to the next one), the name the final tie-breaker. */
export function compareRows(sort: ListSort[]) {
  const criteria = [...sort.map((k) => COMPARE[k]).filter(Boolean), byName];
  return (a: LayoutRow, b: LayoutRow) => {
    for (const compare of criteria) {
      const result = compare(a, b);
      if (result) return result;
    }
    return 0;
  };
}

function groupTitle(row: LayoutRow, by: ListGrouping): string {
  switch (by) {
    case 'CATEGORY':
      return row.category ? GROUP_CATEGORY_TITLES[row.category] : '';
    case 'TCK':
      return row.cells[TCK] || GROUP_WITHOUT_TCK;
    case 'DEPARTMENT':
      return row.meta.department.trim() || GROUP_WITHOUT_DEPARTMENT;
    default:
      return '';
  }
}

/** Order of the groups of a level: categories as in the law; the rest alphabetically, «не вказано» last. */
function groupOrder(by: ListGrouping) {
  if (by === 'CATEGORY') {
    const titles = CATEGORY_ORDER.map((c) => GROUP_CATEGORY_TITLES[c] as string);
    return (a: string, b: string) => titles.indexOf(a) - titles.indexOf(b);
  }
  const last = by === 'TCK' ? GROUP_WITHOUT_TCK : GROUP_WITHOUT_DEPARTMENT;
  return (a: string, b: string) => (a === last ? 1 : b === last ? -1 : a.localeCompare(b, 'uk'));
}

/** «ТЦК — Підрозділ»: the non-empty levels of a group. */
export const groupPath = (levels: string[]) => levels.filter(Boolean).join(GROUP_TITLE_SEPARATOR);

/**
 * Rows sorted by all the criteria and grouped by the levels in their order (nested: the groups of a level inside
 * every group of the outer one); every level ordered by its own rule. Numbers go through the whole list (column 1).
 */
export function arrangeList(rows: LayoutRow[], s: Pick<ListSectionSettings, 'sort' | 'groupBy'>): ListLayoutGroup[] {
  const levels = s.groupBy;
  const sorted = [...rows].sort(compareRows(s.sort));
  const groups = new Map<string, { levels: string[]; items: LayoutRow[] }>();
  for (const row of sorted) {
    const titles = levels.map((by) => groupTitle(row, by));
    const key = JSON.stringify(titles);
    const group = groups.get(key) ?? { levels: titles, items: [] };
    group.items.push(row);
    groups.set(key, group);
  }
  const orders = levels.map(groupOrder);
  const ordered = [...groups.values()].sort((a, b) => {
    for (let i = 0; i < orders.length; i++) {
      const result = a.levels[i] === b.levels[i] ? 0 : orders[i](a.levels[i], b.levels[i]);
      if (result) return result;
    }
    return 0;
  });
  let n = 0;
  return ordered.map((g) => ({
    title: groupPath(g.levels),
    levels: g.levels,
    rows: g.items.map((row) => {
      const cells = [...row.cells];
      cells[0] = String(++n);
      return cells;
    }),
  }));
}

/** The levels where a group differs from the previous one: from the first changed level down (nested headings). */
export function openedLevels(levels: string[], previous: string[] | null): number[] {
  const first = previous ? levels.findIndex((t, i) => t !== previous[i]) : 0;
  if (first < 0) return [];
  return levels.map((_, i) => i).filter((i) => i >= first && levels[i]);
}

/** The list for the built-in document: arranged, only the chosen columns. */
export function layoutList(rows: LayoutRow[], s: ListSectionSettings): ListLayout {
  const columns = visibleColumns(s.columns);
  const indexes = columns.map((c) => COLUMN_INDEX.get(c)!);
  const groups = arrangeList(rows, s).map((g) => ({
    title: g.title,
    levels: g.levels,
    rows: g.rows.map((r) => indexes.map((i) => r[i])),
  }));
  return { columns, groups, count: rows.length };
}

/** Known, unique, «number» first — whatever was saved. */
export function visibleColumns(columns: ListColumnKey[]): ListColumnKey[] {
  const unique = [...new Set(columns.filter((c) => COLUMN_INDEX.has(c)))];
  return ['number', ...unique.filter((c) => c !== 'number')];
}

/** 1-based column numbers of the form for the chosen columns (the numbering row of the table). */
export const formColumnNumbers = (columns: ListColumnKey[]) => columns.map((c) => COLUMN_INDEX.get(c)! + 1);

/** A row for a Word template: every column by its key, «n» — the number. */
export function templateRow(cells: string[]): ListTemplateRow {
  const row: ListTemplateRow = { n: cells[0] };
  LIST_COLUMN_KEYS.forEach((k, i) => (row[k] = cells[i] ?? ''));
  return row;
}

/**
 * The groups for a Word template (one group without a title when there is no grouping): the joined {title} as
 * before, plus the levels and the headings that open at every group (with the people under each heading).
 */
export function templateGroups(rows: LayoutRow[], s: ListSectionSettings): ListTemplateGroup[] {
  const arranged = arrangeList(rows, s);
  /** People under the heading of level `level` that opens at group `index`. */
  const countUnder = (index: number, level: number) => {
    const prefix = JSON.stringify(arranged[index].levels.slice(0, level + 1));
    let count = 0;
    for (let i = index; i < arranged.length; i++) {
      if (JSON.stringify(arranged[i].levels.slice(0, level + 1)) !== prefix) break;
      count += arranged[i].rows.length;
    }
    return count;
  };
  return arranged.map((g, index) => ({
    title: g.title,
    count: g.rows.length,
    rows: g.rows.map(templateRow),
    levels: g.levels,
    level1: g.levels[0] ?? '',
    level2: g.levels[1] ?? '',
    level3: g.levels[2] ?? '',
    headings: openedLevels(g.levels, index ? arranged[index - 1].levels : null).map((level) => ({
      title: g.levels[level],
      level: level + 1,
      count: countUnder(index, level),
    })),
  }));
}
