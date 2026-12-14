import { describe, expect, it } from 'vitest';
import {
  columnItems,
  enabledGrouping,
  fileSize,
  groupingItems,
  normalizeGrouping,
  normalizeSort,
  orderExample,
  sectionBody,
  sortItems,
  toggleColumn,
  withNumberFirst,
} from './list-settings.utils';
import type { ListSectionSettings } from '../interfaces/list-settings.interface';

describe('list settings', () => {
  it('a column on goes to the end, «№» cannot be switched off', () => {
    expect(toggleColumn(['number', 'fullName'], 'rank', true)).toEqual([
      'number',
      'fullName',
      'rank',
    ]);
    expect(toggleColumn(['number', 'fullName', 'rank'], 'fullName', false)).toEqual([
      'number',
      'rank',
    ]);
    expect(toggleColumn(['number', 'fullName'], 'number', false)).toEqual(['number', 'fullName']);
  });

  it('the sortable list holds the columns after «№», the new order keeps «№» first', () => {
    expect(columnItems(['number', 'fullName', 'rank']).map((i) => i.value)).toEqual([
      'fullName',
      'rank',
    ]);
    expect(columnItems(['number', 'fullName'])[0].label).toBe('ПІБ · гр. 4');
    expect(withNumberFirst(['rank', 'fullName'])).toEqual(['number', 'rank', 'fullName']);
  });

  it('old saved values: one criterion — the main one, «NONE» — no sub-headings', () => {
    expect(normalizeSort('RANK')).toEqual(['RANK', 'NAME', 'BIRTH_DATE']);
    expect(normalizeSort(['BIRTH_DATE', 'X', 'BIRTH_DATE'])).toEqual([
      'BIRTH_DATE',
      'NAME',
      'RANK',
    ]);
    expect(normalizeGrouping('NONE')).toEqual([]);
    expect(normalizeGrouping('TCK')).toEqual(['TCK']);
    expect(normalizeGrouping(['DEPARTMENT', 'TCK', 'TCK'])).toEqual(['DEPARTMENT', 'TCK']);
    const old = { sort: 'BIRTH_DATE', groupBy: 'NONE', columns: [], signers: [] };
    expect(sectionBody(old as unknown as ListSectionSettings)).toMatchObject({
      sort: ['BIRTH_DATE', 'NAME', 'RANK'],
      groupBy: [],
    });
  });

  it('the criteria as rows; the levels: switched-on first, the rows keep their place', () => {
    expect(sortItems(['RANK', 'NAME', 'BIRTH_DATE']).map((i) => i.label)).toEqual([
      'Звання',
      'Прізвище',
      'Дата народження',
    ]);
    const items = groupingItems(['DEPARTMENT']);
    expect(items.map((i) => `${i.value}:${i.on}`)).toEqual([
      'DEPARTMENT:true',
      'CATEGORY:false',
      'TCK:false',
    ]);
    const dragged = [items[1], items[0], items[2]];
    expect(groupingItems(['DEPARTMENT'], dragged).map((i) => i.value)).toEqual([
      'CATEGORY',
      'DEPARTMENT',
      'TCK',
    ]);
    // the same rows with another level switched on keep their place
    expect(groupingItems(['TCK'], dragged).map((i) => `${i.value}:${i.on}`)).toEqual([
      'CATEGORY:false',
      'DEPARTMENT:false',
      'TCK:true',
    ]);
    // a nesting the rows on the screen do not match (reset, another list) — laid out anew
    expect(groupingItems(['TCK', 'DEPARTMENT'], dragged).map((i) => i.value)).toEqual([
      'TCK',
      'DEPARTMENT',
      'CATEGORY',
    ]);
    expect(enabledGrouping(dragged)).toEqual(['DEPARTMENT']);
  });

  it('the example line', () => {
    expect(orderExample(['RANK', 'NAME', 'BIRTH_DATE'], ['TCK', 'DEPARTMENT'])).toBe(
      'Підзаголовки: ТЦК → Підрозділ; у межах — за званням, далі за прізвищем, за датою народження',
    );
    expect(orderExample(['NAME'], [])).toBe('Без підзаголовків; усі особи — за прізвищем');
  });

  it('file sizes', () => {
    expect(fileSize(12320)).toBe('12 КБ');
    expect(fileSize(3 * 1024 * 1024)).toBe('3,0 МБ');
  });
});
