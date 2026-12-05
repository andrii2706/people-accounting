import { describe, expect, it } from 'vitest';
import {
  CURRENT_RANKS,
  effectiveRank,
  findRank,
  isConscriptRank,
  isOfficerRank,
  LEGACY_RANKS,
  RANK_OTHER_CODE,
  RANKS,
  rankAgeLimit,
  rankComposition,
  rankCompositionLabel,
  rankSeniority,
  rankTitle,
  rankTitleOf,
} from './ranks.js';

describe('ranks — чинні й старі звання', () => {
  it('чинні коди 0…22 не змінилися, старі — від’ємні й не перетинаються', () => {
    expect(CURRENT_RANKS.map((r) => r.code)).toEqual([...Array(23).keys()]);
    expect(LEGACY_RANKS.every((r) => r.code < 0 && r.legacy)).toBe(true);
    expect(new Set(RANKS.map((r) => r.code)).size).toBe(RANKS.length);
    expect(LEGACY_RANKS.at(-1)?.code).toBe(RANK_OTHER_CODE);
  });

  it('старі звання відповідають чинним за реформами 2016 і 2020 років', () => {
    const map = Object.fromEntries(LEGACY_RANKS.filter((r) => !r.custom).map((r) => [r.army, r.equivalent]));
    expect(map).toEqual({
      рядовий: 2,
      єфрейтор: 3,
      старшина: 7,
      прапорщик: 8,
      'старший прапорщик': 9,
      'генерал-полковник': 21,
      'генерал армії України': 22,
    });
    expect(effectiveRank(-4)?.army).toBe('штаб-сержант');
    expect(effectiveRank(RANK_OTHER_CODE)).toBeUndefined();
    expect(effectiveRank(14)?.code).toBe(14);
  });

  it('друкується старе звання як обране, правила — за відповідником', () => {
    expect(rankTitle(-1)).toBe('рядовий');
    expect(rankTitle(-1, true)).toBe('матрос');
    expect(rankTitle(-4, true)).toBe('мічман');
    expect(rankComposition(-1)).toBe('PRIVATE');
    expect(rankCompositionLabel(-1)).toBe('рядовий склад');
    expect(isOfficerRank(-6)).toBe(true);
    expect(rankAgeLimit(-6)).toBe(65);
    expect(rankAgeLimit(-5)).toBe(60);
    expect(isOfficerRank(-5)).toBe(false);
    expect(rankSeniority(-6)).toBe(21);
  });

  it('«Інше звання»: назва з картки, склад — обраний', () => {
    const other = { rankCode: RANK_OTHER_CODE, rankCustom: '  підполковник медичної служби ', navy: false };
    expect(rankTitleOf(other)).toBe('підполковник медичної служби');
    expect(rankTitle(RANK_OTHER_CODE)).toBe('інше звання');
    expect(rankComposition(other)).toBeNull();
    expect(isOfficerRank(other)).toBe(false);
    const officer = { ...other, rankCustomComposition: 'SENIOR_OFFICER' as const };
    expect(isOfficerRank(officer)).toBe(true);
    expect(rankAgeLimit(officer)).toBe(60);
    expect(rankAgeLimit({ ...other, rankCustomComposition: 'HIGHER_OFFICER' })).toBe(65);
    expect(rankSeniority(officer)).toBe(16);
    expect(rankCompositionLabel(officer)).toBe('старший офіцерський склад');
  });

  it('чинні звання — як раніше', () => {
    expect(isOfficerRank(11)).toBe(false);
    expect(isOfficerRank(12)).toBe(true);
    expect(isConscriptRank(0)).toBe(true);
    expect(isConscriptRank(null)).toBe(false);
    expect(rankTitle(0)).toBe('');
    expect(rankTitle(15, true)).toBe('капітан-лейтенант');
    expect(findRank(99)).toBeUndefined();
    expect(rankAgeLimit(null)).toBeNull();
    expect(rankSeniority(null)).toBeNull();
  });
});
