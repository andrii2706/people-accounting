import {
  LIST_COLUMN_OPTIONS,
  LIST_GROUPING_OPTIONS,
  LIST_SORT_OPTIONS,
} from '../constants/list-settings.constants';
import type { SortableItem } from '../interfaces/label-settings.interface';
import type {
  ListColumnKey,
  ListGrouping,
  ListSectionSettings,
  ListSectionSettingsBody,
  ListSort,
  PriorityItem,
} from '../interfaces/list-settings.interface';

const OPTION = new Map(LIST_COLUMN_OPTIONS.map((o) => [o.value, o]));
const SORTS = LIST_SORT_OPTIONS.map((o) => o.value);
const GROUPINGS = LIST_GROUPING_OPTIONS.map((o) => o.value);
const SORT_OPTION = new Map(LIST_SORT_OPTIONS.map((o) => [o.value, o]));
const GROUPING_OPTION = new Map(LIST_GROUPING_OPTIONS.map((o) => [o.value, o]));

/**
 * All the criteria of the order, each once: the saved ones first (an old single value — the main one), the rest
 * in the default priority (the server does the same; this keeps the page right with an older answer).
 */
export function normalizeSort(saved: unknown): ListSort[] {
  const list = (Array.isArray(saved) ? saved : [saved]).filter((x): x is ListSort =>
    SORTS.includes(x as ListSort),
  );
  return [...new Set([...list, ...SORTS])];
}

/** The levels of sub-headings, each once; an old «NONE» — none, an old single value — one level. */
export function normalizeGrouping(saved: unknown): ListGrouping[] {
  const list = Array.isArray(saved) ? saved : [saved];
  return [...new Set(list.filter((x): x is ListGrouping => GROUPINGS.includes(x as ListGrouping)))];
}

/** What is saved: everything but the template (it is uploaded separately). */
export function sectionBody(s: ListSectionSettings): ListSectionSettingsBody {
  return {
    columns: [...s.columns],
    sort: normalizeSort(s.sort),
    groupBy: normalizeGrouping(s.groupBy),
    title: s.title,
    subtitle: s.subtitle,
    showOutgoing: s.showOutgoing,
    signers: s.signers.map((x) => ({ ...x })),
  };
}

/** A column on or off; a new one goes to the end, «№» stays first. */
export function toggleColumn(
  columns: ListColumnKey[],
  key: ListColumnKey,
  on: boolean,
): ListColumnKey[] {
  if (key === 'number') return columns;
  const rest = columns.filter((c) => c !== key);
  return on ? [...rest, key] : rest;
}

/** The chosen columns after «№» — for the sortable list. */
export function columnItems(columns: ListColumnKey[]): SortableItem[] {
  return columns
    .filter((c) => c !== 'number')
    .map((c) => ({ value: c, label: `${OPTION.get(c)?.label ?? c} · гр. ${OPTION.get(c)?.form}` }));
}

/** The new order from the sortable list, «№» first. */
export const withNumberFirst = (order: string[]): ListColumnKey[] => [
  'number',
  ...(order as ListColumnKey[]),
];

/** The criteria of the order as rows of the priority list. */
export function sortItems(sort: ListSort[]): PriorityItem[] {
  return sort.map((value) => {
    const o = SORT_OPTION.get(value)!;
    return { value, label: o.label, hint: o.hint };
  });
}

/**
 * The levels of sub-headings as rows with switches: the switched-on ones in their nesting, then the others.
 * The rows of the screen keep their place while the switched-on ones are the same (a switched-off row dragged
 * above does not jump back).
 */
export function groupingItems(groupBy: ListGrouping[], previous?: PriorityItem[]): PriorityItem[] {
  const on = new Set(groupBy);
  const kept = previous?.map((i) => i.value as ListGrouping);
  const keep =
    kept?.length === GROUPINGS.length &&
    GROUPINGS.every((g) => kept.includes(g)) &&
    JSON.stringify(kept.filter((g) => on.has(g))) === JSON.stringify(groupBy);
  const order = keep ? kept : [...groupBy, ...GROUPINGS.filter((g) => !on.has(g))];
  return order.map((value) => {
    const o = GROUPING_OPTION.get(value)!;
    return { value, label: o.label, hint: o.hint, on: on.has(value) };
  });
}

/** The switched-on levels in the order of the rows. */
export const enabledGrouping = (items: PriorityItem[]): ListGrouping[] =>
  items.filter((i) => i.on).map((i) => i.value as ListGrouping);

/** «Підзаголовки: ТЦК → Підрозділ; у межах — за званням, далі за прізвищем, за датою народження». */
export function orderExample(sort: ListSort[], groupBy: ListGrouping[]): string {
  const [main, ...rest] = sort.map((k) => SORT_OPTION.get(k)!.phrase);
  const order = rest.length ? `${main}, далі ${rest.join(', ')}` : main;
  if (!groupBy.length) return `Без підзаголовків; усі особи — ${order}`;
  const levels = groupBy.map((g) => GROUPING_OPTION.get(g)!.phrase).join(' → ');
  return `Підзаголовки: ${levels}; у межах — ${order}`;
}

/** 12320 → «12 КБ». */
export function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} КБ`
    : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;
}
