import { describe, expect, it } from 'vitest';
import { RANK_OTHER_CODE } from '../ranks.js';
import { vosCut, vosForRank } from './vos.utils.js';

describe('vosForRank — ВОС за складом звання', () => {
  it('рядовий, сержантський і старшинський склад — лише перші 3 символи', () => {
    expect(vosForRank('999097', { rankCode: 2 })).toBe('999');
    expect(vosForRank('100 915', { rankCode: 6 })).toBe('100');
    expect(vosForRank('837', { rankCode: 9 })).toBe('837');
    // old titles by their equivalent: прапорщик → штаб-сержант
    expect(vosForRank('999097', { rankCode: -4 })).toBe('999');
    expect(vosForRank('999097', { rankCode: -1 })).toBe('999');
  });

  it('офіцери — увесь код', () => {
    expect(vosForRank('999097', { rankCode: 14 })).toBe('999097');
    // генерал-полковник → генерал-лейтенант
    expect(vosForRank('021101А', { rankCode: -6 })).toBe('021101А');
  });

  it('«Інше звання» — за обраним складом', () => {
    expect(vosForRank('999097', { rankCode: RANK_OTHER_CODE, rankCustomComposition: 'SENIOR_OFFICER' })).toBe('999097');
    expect(vosForRank('999097', { rankCode: RANK_OTHER_CODE, rankCustomComposition: 'JUNIOR_NCO' })).toBe('999');
  });

  it('призовник — без ВОС; без звання — як є', () => {
    expect(vosForRank('999097', { rankCode: 0 })).toBe('');
    expect(vosForRank('999097', { rankCode: null })).toBe('999097');
    expect(vosForRank('', { rankCode: 2 })).toBe('');
    expect(vosForRank(null, { rankCode: 14 })).toBe('');
  });

  it('vosCut — чи обрізано', () => {
    expect(vosCut('999097', { rankCode: 2 })).toBe(true);
    expect(vosCut('999', { rankCode: 2 })).toBe(false);
    expect(vosCut('999097', { rankCode: 14 })).toBe(false);
    expect(vosCut('999097', { rankCode: 0 })).toBe(false);
  });
});
