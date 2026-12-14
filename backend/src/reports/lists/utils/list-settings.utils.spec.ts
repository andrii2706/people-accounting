import { describe, expect, it } from 'vitest';
import { DEFAULT_LIST_SECTION } from '../lists.constants.js';
import {
  documentSigners,
  listSectionProblems,
  normalizeGrouping,
  normalizeSort,
  withListDefaults,
} from './list-settings.utils.js';

describe('withListDefaults', () => {
  it('без збережених — стандартні для всіх чотирьох списків', () => {
    const s = withListDefaults(null);
    expect(Object.keys(s)).toEqual(['OFFICERS', 'SOLDIERS', 'WOMEN', 'CONSCRIPTS']);
    expect(s.WOMEN).toEqual(DEFAULT_LIST_SECTION);
  });

  it('биті значення замінюються стандартними, решта зберігається', () => {
    const s = withListDefaults({
      OFFICERS: {
        columns: ['fullName', 'rank'],
        sort: 'BOGUS' as never,
        title: 'СПИСОК',
        signers: [{ position: ' Кадровик ', name: ' Ольга ОБЛІКОВА ' }],
      },
    });
    expect(s.OFFICERS.columns).toEqual(['number', 'fullName', 'rank']);
    expect(s.OFFICERS.sort).toEqual(['NAME', 'RANK', 'BIRTH_DATE']);
    expect(s.OFFICERS.groupBy).toEqual([]);
    expect(s.OFFICERS.title).toBe('СПИСОК');
    expect(s.OFFICERS.signers).toEqual([{ position: 'Кадровик', name: 'Ольга ОБЛІКОВА' }]);
  });
});

describe('старі збережені порядок і підзаголовки', () => {
  it('один критерій — головний, решта за стандартним пріоритетом', () => {
    expect(normalizeSort('RANK')).toEqual(['RANK', 'NAME', 'BIRTH_DATE']);
    expect(normalizeSort('BIRTH_DATE')).toEqual(['BIRTH_DATE', 'NAME', 'RANK']);
    expect(normalizeSort(undefined)).toEqual(['NAME', 'RANK', 'BIRTH_DATE']);
  });

  it('новий список — без повторів і невідомих, відсутні дописуються в кінець', () => {
    expect(normalizeSort(['BIRTH_DATE', 'BOGUS', 'BIRTH_DATE', 'RANK'])).toEqual(['BIRTH_DATE', 'RANK', 'NAME']);
  });

  it('«NONE» — без підзаголовків, одне значення — один рівень, список — як є без повторів', () => {
    expect(normalizeGrouping('NONE')).toEqual([]);
    expect(normalizeGrouping('TCK')).toEqual(['TCK']);
    expect(normalizeGrouping(['DEPARTMENT', 'NONE', 'TCK', 'DEPARTMENT'])).toEqual(['DEPARTMENT', 'TCK']);
    expect(normalizeGrouping(null)).toEqual([]);
  });

  it('у withListDefaults: старі рядкові значення читаються як списки', () => {
    const s = withListDefaults({
      SOLDIERS: { sort: 'RANK' as never, groupBy: 'TCK' as never },
      WOMEN: { groupBy: 'NONE' as never },
    });
    expect(s.SOLDIERS.sort).toEqual(['RANK', 'NAME', 'BIRTH_DATE']);
    expect(s.SOLDIERS.groupBy).toEqual(['TCK']);
    expect(s.WOMEN.groupBy).toEqual([]);
  });
});

describe('listSectionProblems', () => {
  it('потрібна хоч одна колонка крім №, підписант з іменем', () => {
    const problems = listSectionProblems({
      ...DEFAULT_LIST_SECTION,
      columns: ['number'],
      signers: [{ position: 'X', name: '' }],
    });
    expect(problems.map((p) => p.field)).toEqual(['columns', 'signers.0.name']);
  });
});

describe('documentSigners', () => {
  it('без своїх підписантів — керівник', () => {
    expect(documentSigners(DEFAULT_LIST_SECTION, 'Директор', 'Іван ПРИКЛАДНИЙ')).toEqual([
      { position: 'Директор', name: 'Іван ПРИКЛАДНИЙ' },
    ]);
  });
});
