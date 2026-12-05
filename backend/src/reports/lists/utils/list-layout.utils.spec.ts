import { describe, expect, it } from 'vitest';
import type { LayoutRow } from '../../../shared/interfaces/list-settings.interface.js';
import { DEFAULT_LIST_SECTION } from '../lists.constants.js';
import { rankSeniority } from '../../../military/ranks.js';
import {
  arrangeList,
  compareRows,
  formColumnNumbers,
  layoutList,
  openedLevels,
  templateGroups,
  visibleColumns,
} from './list-layout.utils.js';

/** A fictitious row: 18 cells, the name in column 4, the TCK in column 12. */
function row(
  name: string,
  o: Partial<LayoutRow['meta']> & { tck?: string; category?: LayoutRow['category'] } = {},
): LayoutRow {
  const cells = Array.from({ length: 18 }, (_, i) => `c${i + 1}`);
  cells[3] = name;
  cells[11] = o.tck ?? '';
  return {
    cells,
    category: o.category ?? 'LIABLE',
    meta: {
      rankCode: o.rankCode ?? null,
      rankOrder: rankSeniority(o.rankCode ?? null),
      birthDate: o.birthDate ?? null,
      department: o.department ?? '',
    },
  };
}

describe('arrangeList', () => {
  const rows = [
    row('Яковенко', { rankCode: 10, birthDate: '1990-01-01', tck: 'Б ТЦК', category: 'RESERVIST' }),
    row('Андрієнко', { rankCode: 20, birthDate: '1980-01-01', tck: '', department: 'Цех' }),
    row('Бойко', { rankCode: 15, birthDate: null, tck: 'А ТЦК' }),
  ];

  it('за прізвищем, номери наскрізні', () => {
    const [g] = arrangeList(rows, { sort: ['NAME'], groupBy: [] });
    expect(g.rows.map((r) => `${r[0]} ${r[3]}`)).toEqual(['1 Андрієнко', '2 Бойко', '3 Яковенко']);
  });

  it('за званням: старе звання — поряд із відповідником, «Інше» — за складом; старі знімки — за кодом', () => {
    const legacy = [
      row('Гнатюк', { rankCode: -1 }),
      row('Демченко', { rankCode: 5 }),
      row('Ковальчук', { rankCode: -6 }),
      row('Литвин', { rankCode: 20 }),
      { ...row('Мельник', {}), meta: { rankCode: -99, rankOrder: 16, birthDate: null, department: '' } },
      { ...row('Олійник', {}), meta: { rankCode: 3, birthDate: null, department: '' } },
    ];
    expect(arrangeList(legacy, { sort: ['RANK'], groupBy: [] })[0].rows.map((r) => r[3])).toEqual([
      'Ковальчук',
      'Литвин',
      'Мельник',
      'Демченко',
      'Олійник',
      'Гнатюк',
    ]);
  });

  it('за званням (старше вище) і за датою народження (без дати — в кінці)', () => {
    expect(arrangeList(rows, { sort: ['RANK'], groupBy: [] })[0].rows.map((r) => r[3])).toEqual([
      'Андрієнко',
      'Бойко',
      'Яковенко',
    ]);
    expect(arrangeList(rows, { sort: ['BIRTH_DATE'], groupBy: [] })[0].rows.map((r) => r[3])).toEqual([
      'Андрієнко',
      'Яковенко',
      'Бойко',
    ]);
  });

  it('групи за ТЦК: за абеткою, «не вказано» в кінці; нумерація через групи', () => {
    const groups = arrangeList(rows, { sort: ['NAME'], groupBy: ['TCK'] });
    expect(groups.map((g) => g.title)).toEqual(['А ТЦК', 'Б ТЦК', 'ТЦК не вказано']);
    expect(groups.map((g) => g.rows[0][0])).toEqual(['1', '2', '3']);
  });

  it('групи за категорією — у порядку закону; за підрозділом — «Без підрозділу» в кінці', () => {
    expect(arrangeList(rows, { sort: ['NAME'], groupBy: ['CATEGORY'] }).map((g) => g.title)).toEqual([
      'Військовозобов’язані',
      'Резервісти',
    ]);
    expect(arrangeList(rows, { sort: ['NAME'], groupBy: ['DEPARTMENT'] }).map((g) => g.title)).toEqual([
      'Цех',
      'Без підрозділу',
    ]);
  });
});

describe('кілька критеріїв порядку', () => {
  const people = [
    row('Гончар', { rankCode: 10, birthDate: '1990-05-05' }),
    row('Бондар', { rankCode: 10, birthDate: '1985-01-01' }),
    row('Антоненко', { rankCode: 20, birthDate: '1990-05-05' }),
    row('Бондар', { rankCode: 15, birthDate: '1970-01-01' }),
    row('Дяченко', { rankCode: null, birthDate: '1960-01-01' }),
  ];
  const names = (sort: Parameters<typeof compareRows>[0]) =>
    arrangeList(people, { sort, groupBy: [] })[0].rows.map((r) => r[3]);

  it('звання, далі дата народження, далі прізвище: рівні значення переходять до наступного критерію', () => {
    // the two of rank 10 — the older first (Бондар 1985, Гончар 1990); Дяченко without a rank — at the end
    expect(names(['RANK', 'BIRTH_DATE', 'NAME'])).toEqual(['Антоненко', 'Бондар', 'Бондар', 'Гончар', 'Дяченко']);
  });

  it('дата народження, далі звання: однакова дата — старше звання вище', () => {
    expect(names(['BIRTH_DATE', 'RANK', 'NAME'])).toEqual(['Дяченко', 'Бондар', 'Бондар', 'Антоненко', 'Гончар']);
  });

  it('прізвище, далі звання: однофамільці — за званням; останній розв’язувач — прізвище', () => {
    const [g] = arrangeList(people, { sort: ['NAME', 'RANK'], groupBy: [] });
    expect(g.rows.map((r) => r[3])).toEqual(['Антоненко', 'Бондар', 'Бондар', 'Гончар', 'Дяченко']);
    // Бондар of rank 15 (1970) before Бондар of rank 10 (1985)
    expect(compareRows(['NAME', 'RANK'])(people[3], people[1])).toBeLessThan(0);
    expect(compareRows(['RANK'])(people[0], people[1])).toBeGreaterThan(0);
    expect(compareRows([])(people[2], people[0])).toBeLessThan(0);
  });
});

describe('вкладені підзаголовки', () => {
  const people = [
    row('Яковенко', { tck: 'Б ТЦК', department: 'Цех', category: 'RESERVIST' }),
    row('Андрієнко', { tck: 'А ТЦК', department: 'Склад' }),
    row('Бойко', { tck: 'А ТЦК', department: 'Цех' }),
    row('Василенко', { tck: '', department: '' }),
    row('Гнатюк', { tck: 'А ТЦК', department: 'Цех' }),
  ];

  it('0 рівнів — одна група без заголовка', () => {
    const groups = arrangeList(people, { sort: ['NAME'], groupBy: [] });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ title: '', levels: [] });
  });

  it('2 рівні: ТЦК → підрозділ, кожен рівень за своїм правилом, нумерація наскрізна', () => {
    const groups = arrangeList(people, { sort: ['NAME'], groupBy: ['TCK', 'DEPARTMENT'] });
    expect(groups.map((g) => g.levels)).toEqual([
      ['А ТЦК', 'Склад'],
      ['А ТЦК', 'Цех'],
      ['Б ТЦК', 'Цех'],
      ['ТЦК не вказано', 'Без підрозділу'],
    ]);
    expect(groups.map((g) => g.title)).toEqual([
      'А ТЦК — Склад',
      'А ТЦК — Цех',
      'Б ТЦК — Цех',
      'ТЦК не вказано — Без підрозділу',
    ]);
    expect(groups.flatMap((g) => g.rows.map((r) => `${r[0]} ${r[3]}`))).toEqual([
      '1 Андрієнко',
      '2 Бойко',
      '3 Гнатюк',
      '4 Яковенко',
      '5 Василенко',
    ]);
  });

  it('порядок рівнів має значення: підрозділ → ТЦК', () => {
    const groups = arrangeList(people, { sort: ['NAME'], groupBy: ['DEPARTMENT', 'TCK'] });
    expect(groups.map((g) => g.title)).toEqual([
      'Склад — А ТЦК',
      'Цех — А ТЦК',
      'Цех — Б ТЦК',
      'Без підрозділу — ТЦК не вказано',
    ]);
  });

  it('3 рівні: категорія (за законом) → ТЦК → підрозділ', () => {
    const groups = arrangeList(people, { sort: ['NAME'], groupBy: ['CATEGORY', 'TCK', 'DEPARTMENT'] });
    expect(groups.map((g) => g.levels[0])).toEqual([
      'Військовозобов’язані',
      'Військовозобов’язані',
      'Військовозобов’язані',
      'Резервісти',
    ]);
    expect(groups.at(-1)!.title).toBe('Резервісти — Б ТЦК — Цех');
  });

  it('заголовки відкриваються з першого зміненого рівня', () => {
    expect(openedLevels(['А', 'X'], null)).toEqual([0, 1]);
    expect(openedLevels(['А', 'Y'], ['А', 'X'])).toEqual([1]);
    expect(openedLevels(['Б', 'Y'], ['А', 'Y'])).toEqual([0, 1]);
    expect(openedLevels(['А', 'Y'], ['А', 'Y'])).toEqual([]);
    expect(openedLevels(['', 'Y'], null)).toEqual([1]);
  });

  it('у шаблоні Word: {title} — увесь шлях (старий контракт), рівні й заголовки з кількістю осіб', () => {
    const groups = templateGroups(people, { ...DEFAULT_LIST_SECTION, groupBy: ['TCK', 'DEPARTMENT'] });
    expect(groups[0]).toMatchObject({
      title: 'А ТЦК — Склад',
      count: 1,
      levels: ['А ТЦК', 'Склад'],
      level1: 'А ТЦК',
      level2: 'Склад',
      level3: '',
      headings: [
        { title: 'А ТЦК', level: 1, count: 3 },
        { title: 'Склад', level: 2, count: 1 },
      ],
    });
    expect(groups[1].headings).toEqual([{ title: 'Цех', level: 2, count: 2 }]);
    expect(groups[2].headings.map((h) => h.title)).toEqual(['Б ТЦК', 'Цех']);
  });
});

describe('layoutList', () => {
  it('лише обрані колонки в обраному порядку, «№» першим', () => {
    const layout = layoutList([row('Бойко')], { ...DEFAULT_LIST_SECTION, columns: ['fullName', 'number', 'tck'] });
    expect(layout.columns).toEqual(['number', 'fullName', 'tck']);
    expect(layout.groups[0].rows[0]).toEqual(['1', 'Бойко', '']);
    expect(formColumnNumbers(layout.columns)).toEqual([1, 4, 12]);
  });

  it('невідомі й повторені колонки відкидаються', () => {
    expect(visibleColumns(['rank', 'rank', 'bogus' as never])).toEqual(['number', 'rank']);
  });
});

describe('templateGroups', () => {
  it('кожна колонка за ключем і номер {n}', () => {
    const [g] = templateGroups([row('Бойко', { tck: 'А ТЦК' })], DEFAULT_LIST_SECTION);
    expect(g).toMatchObject({ title: '', count: 1, levels: [], headings: [] });
    expect(g.rows[0]).toMatchObject({ n: '1', number: '1', fullName: 'Бойко', tck: 'А ТЦК', notices: 'c18' });
  });
});
