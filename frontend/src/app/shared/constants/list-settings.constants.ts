import type {
  ListColumnOption,
  ListGrouping,
  ListOrderOption,
  ListSort,
} from '../interfaces/list-settings.interface';
import type { SelectOption } from '../interfaces/ui.interface';
import type { ListSection } from '../interfaces/dictionary.interface';
import { LIST_COLUMNS, LIST_TABS } from './lists.constants';

const KEYS = [
  'number',
  'category',
  'rank',
  'fullName',
  'birthDate',
  'registryNumber',
  'taxNumber',
  'vos',
  'militaryDoc',
  'passport',
  'address',
  'tck',
  'deferral',
  'reservation',
  'served',
  'mobilizationOrder',
  'position',
  'notices',
] as const;

/** The 18 columns of the form, in its order. */
export const LIST_COLUMN_OPTIONS: ListColumnOption[] = KEYS.map((value, i) => ({
  value,
  label: LIST_COLUMNS[i],
  form: i + 1,
}));

/** The criteria of the order of the people in their default priority. */
export const LIST_SORT_OPTIONS: ListOrderOption<ListSort>[] = [
  { value: 'NAME', label: 'Прізвище', hint: 'за абеткою', phrase: 'за прізвищем' },
  { value: 'RANK', label: 'Звання', hint: 'від старшого', phrase: 'за званням' },
  {
    value: 'BIRTH_DATE',
    label: 'Дата народження',
    hint: 'від старших',
    phrase: 'за датою народження',
  },
];

/** The levels of sub-headings in their default nesting. */
export const LIST_GROUPING_OPTIONS: ListOrderOption<ListGrouping>[] = [
  { value: 'CATEGORY', label: 'Категорія', hint: 'як у законі', phrase: 'Категорія' },
  { value: 'TCK', label: 'ТЦК', hint: 'де на обліку', phrase: 'ТЦК' },
  { value: 'DEPARTMENT', label: 'Підрозділ', hint: 'з картки працівника', phrase: 'Підрозділ' },
];

export const MAX_LIST_SIGNERS = 3;
export const MAX_LIST_TITLE = 200;
export const MAX_LIST_SUBTITLE = 500;
/** An uploaded Word template — not more than 2 MB. */
export const MAX_TEMPLATE_BYTES = 2 * 1024 * 1024;

/** The four lists as tabs of the settings page. */
export const LIST_SECTION_TABS = LIST_TABS.filter(
  (t): t is SelectOption<ListSection> => t.value !== 'ALL',
);
