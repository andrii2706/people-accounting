import { describe, expect, it } from 'vitest';
import type { Rank } from '../interfaces/dictionary.interface';
import {
  effectiveRank,
  isConscriptCode,
  isCustomRank,
  isOfficerRank,
  rankAgeLimit,
  rankComposition,
  rankCompositionLabel,
  rankSelectOptions,
  rankTitle,
  vosForRank,
} from './rank.utils';

const rank = (r: Partial<Rank> & Pick<Rank, 'code' | 'army' | 'composition'>): Rank => ({
  navy: r.army,
  ageLimit: 60,
  compositionLabel: '',
  ...r,
});

const RANKS: Rank[] = [
  rank({ code: 0, army: 'призовник', composition: 'CONSCRIPT', compositionLabel: 'призовник' }),
  rank({
    code: 2,
    army: 'солдат',
    navy: 'матрос',
    composition: 'PRIVATE',
    compositionLabel: 'рядовий склад',
  }),
  rank({ code: 8, army: 'штаб-сержант', navy: 'штаб-старшина', composition: 'SENIOR_NCO' }),
  rank({
    code: 21,
    army: 'генерал-лейтенант',
    composition: 'HIGHER_OFFICER',
    compositionLabel: 'вищий офіцерський склад',
  }),
  rank({
    code: -1,
    army: 'рядовий',
    navy: 'матрос',
    composition: 'PRIVATE',
    legacy: true,
    equivalent: 2,
    compositionLabel: 'рядовий склад',
  }),
  rank({
    code: -4,
    army: 'прапорщик',
    navy: 'мічман',
    composition: 'SENIOR_NCO',
    legacy: true,
    equivalent: 8,
  }),
  rank({
    code: -6,
    army: 'генерал-полковник',
    composition: 'HIGHER_OFFICER',
    legacy: true,
    equivalent: 21,
  }),
  rank({ code: -99, army: 'інше звання', composition: 'PRIVATE', legacy: true, custom: true }),
];

describe('rank.utils — правила за визначенням звання', () => {
  it('старе звання — за відповідником, «Інше» — за обраним складом', () => {
    expect(effectiveRank(RANKS, '-6')?.code).toBe(21);
    expect(effectiveRank(RANKS, -99)).toBeUndefined();
    expect(isOfficerRank(RANKS, '-6')).toBe(true);
    expect(isOfficerRank(RANKS, '-1')).toBe(false);
    expect(rankComposition(RANKS, '-4')).toBe('SENIOR_NCO');
    expect(isOfficerRank(RANKS, '-99', 'JUNIOR_OFFICER')).toBe(true);
    expect(isOfficerRank(RANKS, '-99', '')).toBe(false);
    expect(isOfficerRank(RANKS, '')).toBe(false);
    expect(isConscriptCode('0')).toBe(true);
    expect(isCustomRank('-99')).toBe(true);
    expect(rankCompositionLabel(RANKS, '-99', 'SENIOR_OFFICER')).toBe('старший офіцерський склад');
    expect(rankCompositionLabel(RANKS, '-1')).toBe('рядовий склад');
  });

  it('ВОС: офіцер — увесь, рядовий / сержант / прапорщик — 3, призовник — немає', () => {
    expect(vosForRank('999097', RANKS, '2')).toBe('999');
    expect(vosForRank('999 097', RANKS, '-4')).toBe('999');
    expect(vosForRank('999097', RANKS, '-6')).toBe('999097');
    expect(vosForRank('999097', RANKS, '-99', 'HIGHER_OFFICER')).toBe('999097');
    expect(vosForRank('999097', RANKS, '-99', 'PRIVATE')).toBe('999');
    expect(vosForRank('999097', RANKS, '0')).toBe('');
    expect(vosForRank('999097', RANKS, '')).toBe('999097');
  });

  it('граничний вік: старе — відповідника, «Інше» — складу', () => {
    expect(rankAgeLimit(RANKS, '-6')).toBe(60);
    expect(
      rankAgeLimit(
        [
          ...RANKS,
          rank({ code: 22, army: 'генерал', composition: 'HIGHER_OFFICER', ageLimit: 65 }),
        ],
        '-99',
        'HIGHER_OFFICER',
      ),
    ).toBe(65);
    expect(rankAgeLimit(RANKS, '-99', '')).toBeNull();
    expect(rankAgeLimit(RANKS, '')).toBeNull();
  });

  it('назва: старе — як обране, «Інше» — як вписано', () => {
    expect(rankTitle(RANKS, -1)).toBe('рядовий');
    expect(rankTitle(RANKS, -4, true)).toBe('мічман');
    expect(rankTitle(RANKS, -99, false, ' старшина запасу ')).toBe('старшина запасу');
    expect(rankTitle(RANKS, 0)).toBe('');
  });

  it('пункти списку з групами; підказка старого звання — склад і чинне звання', () => {
    const options = rankSelectOptions(RANKS, false);
    expect(options.filter((o) => o.group === 'Чинні звання').map((o) => o.value)).toEqual([
      '0',
      '2',
      '8',
      '21',
    ]);
    expect(options.at(-1)).toMatchObject({
      value: '-99',
      label: 'Інше звання…',
      group: 'Старі звання (з документів)',
    });
    expect(options.find((o) => o.value === '-1')?.hint).toBe('тепер — солдат');
    expect(rankSelectOptions(RANKS, true).find((o) => o.value === '-4')?.label).toBe('мічман');
  });
});
