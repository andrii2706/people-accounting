import type {
  ListColumnKey,
  ListGrouping,
  ListSectionSettings,
  ListSort,
  TemplatePlaceholder,
} from '../../shared/interfaces/list-settings.interface.js';
import type { UserRole } from '../../shared/interfaces/auth.interface.js';
import type { ListSection } from '../../shared/interfaces/dictionary.interface.js';
import { ENTITY_MANAGERS } from '../../users/users.constants.js';

/** The cells of a list row in the order of the form (Annex 5, columns 1–18). */
export const LIST_COLUMN_KEYS: ListColumnKey[] = [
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
];

/** The criteria of the order of the rows in their default priority. */
export const LIST_SORTS: ListSort[] = ['NAME', 'RANK', 'BIRTH_DATE'];
/** The levels of sub-headings in their default nesting. */
export const LIST_GROUPINGS: ListGrouping[] = ['CATEGORY', 'TCK', 'DEPARTMENT'];
/** Joins the levels of a group into the {title} of a Word template: «ТЦК — Підрозділ». */
export const GROUP_TITLE_SEPARATOR = ' — ';

export const DEFAULT_LIST_SECTION: ListSectionSettings = {
  columns: [...LIST_COLUMN_KEYS],
  sort: [...LIST_SORTS],
  groupBy: [],
  title: '',
  subtitle: '',
  showOutgoing: true,
  signers: [],
  template: null,
};

export const MAX_LIST_SIGNERS = 3;
export const MAX_LIST_TITLE = 200;
export const MAX_LIST_SUBTITLE = 500;

/** Who forms the lists and sets how they look. */
export const LIST_ROLES: UserRole[] = [...ENTITY_MANAGERS, 'HR'];

/** How many formed lists the history shows. */
export const LIST_SNAPSHOTS_SHOWN = 100;

/** A Word template: the file and everything inside it unpacked (a guard against «zip bombs»). */
export const MAX_TEMPLATE_BYTES = 2 * 1024 * 1024;
export const MAX_TEMPLATE_UNZIPPED = 30 * 1024 * 1024;

/** The file of an extract is named as the page of the extracts. */
export const EXTRACT_FILE_NAME = 'Витяг зі списків персонального обліку для звірок';

export const GROUP_WITHOUT_TCK = 'ТЦК не вказано';
export const GROUP_WITHOUT_DEPARTMENT = 'Без підрозділу';
export const GROUP_CATEGORY_TITLES = {
  LIABLE: 'Військовозобов’язані',
  RESERVIST: 'Резервісти',
  CONSCRIPT: 'Призовники',
} as const;

/** Placeholders of a template: data of the document … */
export const DOCUMENT_PLACEHOLDERS: TemplatePlaceholder[] = [
  { tag: '{title}', description: 'Заголовок: «СПИСКИ» або «ВИТЯГ ІЗ СПИСКІВ» (чи ваш із налаштувань)' },
  { tag: '{subtitle}', description: 'Рядок під заголовком: «персонального військового обліку … , які працюють в …»' },
  {
    tag: '{whom}',
    description: 'Кого містить список: «військовозобов’язаних та резервістів офіцерського складу» тощо',
  },
  { tag: '{date}', description: 'Станом на (дд.мм.рррр)' },
  { tag: '{outNumber}', description: 'Вихідний номер листа (порожньо, якщо лист не зареєстровано)' },
  { tag: '{outDate}', description: 'Дата вихідного листа' },
  { tag: '{extractTck}', description: 'ТЦК та СП, для якого витяг (порожньо для списків)' },
  { tag: '{count}', description: 'Кількість осіб у списку' },
  { tag: '{org.fullName}', description: 'Повна назва юрособи' },
  { tag: '{org.shortName}', description: 'Скорочена назва' },
  { tag: '{org.edrpou}', description: 'Код ЄДРПОУ' },
  { tag: '{org.address}', description: 'Адреса' },
  { tag: '{org.headPosition}', description: 'Посада керівника' },
  { tag: '{org.headName}', description: 'Керівник («Іван ПРИКЛАДНИЙ»)' },
  {
    tag: '{#rows} … {/rows}',
    description: 'Повторити для кожної особи (поставте в першу й останню клітинку рядка таблиці)',
  },
  {
    tag: '{#groups}{title} … {#rows}…{/rows}{/groups}',
    description:
      'Те саме з підзаголовками: група — найглибший рівень; {title} — увесь шлях («ТЦК — Підрозділ»), {count}, {#rows}',
  },
  {
    tag: '{#groups}{#headings}{title}{/headings} … {/groups}',
    description:
      'Вкладені підзаголовки: заголовки рівнів, що починаються з цієї групи ({title}, {level} — 1 зовнішній, {count})',
  },
  {
    tag: '{level1} {level2} {level3}',
    description:
      'У {#groups}: назва групи на 1-му, 2-му, 3-му рівні (порожньо, якщо рівня немає); усі — {#levels}{.}{/levels}',
  },
  { tag: '{#signers}{position} {name}{/signers}', description: 'Підписанти' },
];

/** … and of a row (inside {#rows}…{/rows}). */
export const ROW_PLACEHOLDERS: Record<ListColumnKey, string> = {
  number: '{n} — порядковий номер (графа 1)',
  category: '{category} — категорія військового обов’язку (2)',
  rank: '{rank} — військове звання (3)',
  fullName: '{fullName} — ПІБ (4)',
  birthDate: '{birthDate} — дата народження (5)',
  registryNumber: '{registryNumber} — номер в Оберегу (6)',
  taxNumber: '{taxNumber} — РНОКПП (7)',
  vos: '{vos} — ВОС (8)',
  militaryDoc: '{militaryDoc} — військово-обліковий документ (9)',
  passport: '{passport} — паспорт (10)',
  address: '{address} — адреса (11)',
  tck: '{tck} — ТЦК (12)',
  deferral: '{deferral} — відстрочка (13)',
  reservation: '{reservation} — спецоблік / бронювання (14)',
  served: '{served} — проходження служби (15)',
  mobilizationOrder: '{mobilizationOrder} — мобілізаційне розпорядження (16)',
  position: '{position} — посада (17)',
  notices: '{notices} — повідомлення про призначення / звільнення (18)',
};

/** Tags a template may use (anything else is most likely a typo). */
export const KNOWN_TEMPLATE_TAGS = new Set([
  'title',
  'subtitle',
  'whom',
  'date',
  'outNumber',
  'outDate',
  'count',
  'extract',
  'org',
  'org.fullName',
  'org.shortName',
  'org.edrpou',
  'org.address',
  'org.headPosition',
  'org.headName',
  'rows',
  'groups',
  'levels',
  // the current item of a loop of plain values: {#levels}{.}{/levels}
  '.',
  'level1',
  'level2',
  'level3',
  'headings',
  'level',
  'signers',
  'position',
  'name',
  'n',
  ...LIST_COLUMN_KEYS,
]);

/** File names of the lists inside a .zip (several lists with own templates). */
export const LIST_FILE_NAMES: Record<ListSection, string> = {
  OFFICERS: '1 Офіцерський склад',
  SOLDIERS: '2 Рядовий, сержантський і старшинський склад',
  WOMEN: '3 Жінки',
  CONSCRIPTS: '4 Призовники',
};
