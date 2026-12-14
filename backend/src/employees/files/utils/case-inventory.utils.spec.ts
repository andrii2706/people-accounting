import { describe, expect, it } from 'vitest';
import { person } from '../../../../test/fixtures.js';
import type { Employee } from '../../entities/employee.entity.js';
import { CASE_INVENTORY_NO_GROUP } from '../employee-files.constants.js';
import { caseInventoryParts, documentKinds, removedFromRegister } from './case-inventory.utils.js';

const DATE = '2026-12-14';
const card = (id: string, over: Record<string, unknown> = {}) => ({ id, ...person(over) }) as unknown as Employee;

describe('опис справи: хто в якій справі', () => {
  it('на обліку — за групами списків, за прізвищем; зняті — окремо з приміткою; без копій — ніде', () => {
    const people = [
      card('a', { lastName: 'Яковенко', militaryDocuments: [{ type: 'Військовий квиток' }] }),
      card('b', { lastName: 'Андрієнко' }),
      card('c', { lastName: 'Офіцерук', rankCode: 13 }),
      card('d', { lastName: 'Звільнений', dismissalDate: '2026-12-01' }),
      card('e', { lastName: 'Знятий', militaryRegistered: false }),
      card('f', { lastName: 'Безкопійний' }),
      card('g', { lastName: 'Беззванний', rankCode: null }),
    ];
    const copies = new Map([
      ['a', 2],
      ['b', 1],
      ['c', 1],
      ['d', 3],
      ['e', 1],
      ['g', 1],
    ]);
    const { groups, removed } = caseInventoryParts(people, copies, DATE);
    const soldiers = groups.find((g) => g.title.includes('рядового'));
    expect(soldiers?.rows.map((r) => r.fullName.split(' ')[0])).toEqual(['Андрієнко', 'Яковенко']);
    expect(soldiers?.rows[1]).toMatchObject({ copies: 2, documents: 'Військовий квиток', note: '' });
    expect(groups.find((g) => g.title.includes('офіцерського'))?.rows).toHaveLength(1);
    expect(groups.at(-1)?.title).toBe(CASE_INVENTORY_NO_GROUP);
    expect(removed.map((r) => [r.fullName.split(' ')[0], r.note])).toEqual([
      ['Звільнений', 'звільнено 01.12.2026'],
      ['Знятий', 'знято з військового обліку'],
    ]);
    const everyone = [...groups.flatMap((g) => g.rows), ...removed].map((r) => r.fullName);
    expect(everyone.some((n) => n.startsWith('Безкопійний'))).toBe(false);
  });

  it('звільнений у день опису ще працює; без документів — загальна назва', () => {
    expect(removedFromRegister(card('x', { dismissalDate: DATE }), DATE)).toBe(false);
    expect(documentKinds(card('x'))).toBe('Військово-обліковий документ');
  });
});
