import { describe, expect, it } from 'vitest';
import type { Employee } from '../employees/entities/employee.entity.js';
import { noticeSnapshot } from './notice-snapshot.js';

const card = (over: Partial<Employee>) =>
  ({
    lastName: 'Приклад',
    firstName: 'Петро',
    middleName: 'Іванович',
    gender: 'M',
    birthDate: '1990-04-15',
    registryNumber: '',
    militaryDocuments: [],
    vos: '999097',
    rankCode: 2,
    rankCustom: null,
    rankCustomComposition: null,
    navy: false,
    registeredAddress: '',
    actualAddress: '',
    ...over,
  }) as unknown as Employee;

describe('повідомлення в ТЦК: звання й ВОС', () => {
  it('старе звання — як обране, ВОС рядового — перші 3 цифри', () => {
    const n = noticeSnapshot(card({ rankCode: -1 }), []);
    expect([n.rank, n.vos, n.conscript]).toEqual(['рядовий', '999', false]);
  });

  it('«Інше звання» з офіцерським складом — назва з картки, ВОС повністю', () => {
    const n = noticeSnapshot(
      card({ rankCode: -99, rankCustom: 'полковник юстиції', rankCustomComposition: 'SENIOR_OFFICER' }),
      [],
    );
    expect([n.rank, n.vos]).toEqual(['полковник юстиції', '999097']);
  });

  it('призовник — без звання й ВОС', () => {
    const n = noticeSnapshot(card({ rankCode: 0 }), []);
    expect([n.rank, n.vos, n.conscript]).toEqual(['', '', true]);
  });
});
