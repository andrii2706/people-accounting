import { describe, expect, it } from 'vitest';
import type { Employee } from '../entities/employee.entity.js';
import { applyDeferral, applyRank } from './employee-normalize.utils.js';

const card = (overrides: Partial<Employee>) =>
  ({
    reserved: false,
    deferralConscriptionBasis: '',
    deferralMobilizationBasis: '',
    deferralUntil: null,
    deferralUntilMobilizationEnd: false,
    nextVlkDate: null,
    partTimeNotInQuota: true,
    ...overrides,
  }) as Employee;

describe('відмітка «сумісник — не враховується у квоту»', () => {
  it('лишається разом із відстрочкою', () => {
    const e = card({ deferralMobilizationBasis: 'п. 9 ч. 1 ст. 23', deferralUntil: '2027-01-01' });
    applyDeferral(e);
    expect(e.partTimeNotInQuota).toBe(true);
  });

  it('знімається без відстрочки', () => {
    const e = card({});
    applyDeferral(e);
    expect(e.partTimeNotInQuota).toBe(false);
  });

  it('знімається, коли працівника заброньовано', () => {
    const e = card({ reserved: true, deferralMobilizationBasis: 'п. 9 ч. 1 ст. 23' });
    applyDeferral(e);
    expect(e.partTimeNotInQuota).toBe(false);
  });
});

describe('звання: «Інше звання» і ВОС за складом', () => {
  const ranked = (overrides: Partial<Employee>) =>
    ({ rankCode: 2, rankCustom: null, rankCustomComposition: null, vos: '', ...overrides }) as Employee;

  it('інше звання очищує назву й склад', () => {
    const e = ranked({ rankCode: 3, rankCustom: 'кадет', rankCustomComposition: 'PRIVATE' });
    applyRank(e);
    expect([e.rankCustom, e.rankCustomComposition]).toEqual([null, null]);
  });

  it('«Інше звання»: назва без пробілів по краях, обидва поля обов’язкові', () => {
    const e = ranked({ rankCode: -99, rankCustom: '  кадет ', rankCustomComposition: 'PRIVATE' });
    applyRank(e);
    expect(e.rankCustom).toBe('кадет');
    expect(() => applyRank(ranked({ rankCode: -99, rankCustom: ' ', rankCustomComposition: 'PRIVATE' }))).toThrow();
    expect(() => applyRank(ranked({ rankCode: -99, rankCustom: 'кадет' }))).toThrow();
  });

  it('ВОС рядового, сержанта, прапорщика — перші 3 цифри; офіцера — увесь', () => {
    const cut = (o: Partial<Employee>) => {
      const e = ranked({ vos: '999097', ...o });
      applyRank(e);
      return e.vos;
    };
    expect(cut({ rankCode: 2 })).toBe('999');
    expect(cut({ rankCode: -4 })).toBe('999');
    expect(cut({ rankCode: 14 })).toBe('999097');
    expect(cut({ rankCode: -6 })).toBe('999097');
    expect(cut({ rankCode: -99, rankCustom: 'капітан', rankCustomComposition: 'JUNIOR_OFFICER' })).toBe('999097');
    expect(cut({ rankCode: -99, rankCustom: 'старшина', rankCustomComposition: 'SENIOR_NCO' })).toBe('999');
    // a conscript keeps what was typed (never printed)
    expect(cut({ rankCode: 0 })).toBe('999097');
  });
});
