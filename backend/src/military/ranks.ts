import type { CompositionKey, RankDef, RankRef, RankTitleRef } from '../shared/interfaces/dictionary.interface.js';

/** «Інше звання»: a title from an old document that is not in the list — typed by hand with its composition. */
export const RANK_OTHER_CODE = -99;

/**
 * The current ranks — taken from sheet EDU_TCK (columns M/N/O/Q) of the file new_military_list v8.6.
 * code 0 — conscript (no rank). The codes are stored in the cards: never change them.
 */
export const CURRENT_RANKS: readonly RankDef[] = [
  { code: 0, army: 'призовник', navy: 'призовник', ageLimit: 60, composition: 'CONSCRIPT' },
  { code: 1, army: 'рекрут', navy: 'рекрут', ageLimit: 60, composition: 'PRIVATE' },
  { code: 2, army: 'солдат', navy: 'матрос', ageLimit: 60, composition: 'PRIVATE' },
  { code: 3, army: 'старший солдат', navy: 'старший матрос', ageLimit: 60, composition: 'PRIVATE' },
  { code: 4, army: 'молодший сержант', navy: 'старшина 2 статті', ageLimit: 60, composition: 'JUNIOR_NCO' },
  { code: 5, army: 'сержант', navy: 'старшина 1 статті', ageLimit: 60, composition: 'JUNIOR_NCO' },
  { code: 6, army: 'старший сержант', navy: 'головний старшина', ageLimit: 60, composition: 'SENIOR_NCO' },
  { code: 7, army: 'головний сержант', navy: 'головний корабельний старшина', ageLimit: 60, composition: 'SENIOR_NCO' },
  { code: 8, army: 'штаб-сержант', navy: 'штаб-старшина', ageLimit: 60, composition: 'SENIOR_NCO' },
  { code: 9, army: 'майстер-сержант', navy: 'майстер-старшина', ageLimit: 60, composition: 'HIGHER_NCO' },
  {
    code: 10,
    army: 'старший майстер-сержант',
    navy: 'старший майстер-старшина',
    ageLimit: 60,
    composition: 'HIGHER_NCO',
  },
  {
    code: 11,
    army: 'головний майстер-сержант',
    navy: 'головний майстер-старшина',
    ageLimit: 60,
    composition: 'HIGHER_NCO',
  },
  { code: 12, army: 'молодший лейтенант', navy: 'молодший лейтенант', ageLimit: 60, composition: 'JUNIOR_OFFICER' },
  { code: 13, army: 'лейтенант', navy: 'лейтенант', ageLimit: 60, composition: 'JUNIOR_OFFICER' },
  { code: 14, army: 'старший лейтенант', navy: 'старший лейтенант', ageLimit: 60, composition: 'JUNIOR_OFFICER' },
  { code: 15, army: 'капітан', navy: 'капітан-лейтенант', ageLimit: 60, composition: 'JUNIOR_OFFICER' },
  { code: 16, army: 'майор', navy: 'капітан 3 рангу', ageLimit: 60, composition: 'SENIOR_OFFICER' },
  { code: 17, army: 'підполковник', navy: 'капітан 2 рангу', ageLimit: 60, composition: 'SENIOR_OFFICER' },
  { code: 18, army: 'полковник', navy: 'капітан 1 рангу', ageLimit: 60, composition: 'SENIOR_OFFICER' },
  { code: 19, army: 'бригадний генерал', navy: 'комодор', ageLimit: 65, composition: 'HIGHER_OFFICER' },
  { code: 20, army: 'генерал-майор', navy: 'контр-адмірал', ageLimit: 65, composition: 'HIGHER_OFFICER' },
  { code: 21, army: 'генерал-лейтенант', navy: 'віце-адмірал', ageLimit: 65, composition: 'HIGHER_OFFICER' },
  { code: 22, army: 'генерал', navy: 'адмірал', ageLimit: 65, composition: 'HIGHER_OFFICER' },
];

/**
 * Titles from before the reforms (Laws No. 1215-VIII of 2016 and No. 205-IX of 2019, in force since 01.10.2020),
 * as they are still written in old military documents: printed as typed, the rules follow `equivalent` (the
 * current rank the reform renamed it to). Negative codes: they never collide with the current ones, and a
 * forgotten `code >= 12` check never takes them for officers. Where the navy had no separate old title,
 * the navy title is the army one.
 */
const LEGACY: readonly { code: number; army: string; navy: string; equivalent: number }[] = [
  { code: -1, army: 'рядовий', navy: 'матрос', equivalent: 2 },
  { code: -2, army: 'єфрейтор', navy: 'старший матрос', equivalent: 3 },
  { code: -3, army: 'старшина', navy: 'старшина', equivalent: 7 },
  { code: -4, army: 'прапорщик', navy: 'мічман', equivalent: 8 },
  { code: -5, army: 'старший прапорщик', navy: 'старший мічман', equivalent: 9 },
  { code: -6, army: 'генерал-полковник', navy: 'генерал-полковник', equivalent: 21 },
  { code: -7, army: 'генерал армії України', navy: 'генерал армії України', equivalent: 22 },
];

export const LEGACY_RANKS: readonly RankDef[] = [
  ...LEGACY.map((l) => {
    const current = CURRENT_RANKS.find((r) => r.code === l.equivalent)!;
    return { ...l, ageLimit: current.ageLimit, composition: current.composition, legacy: true };
  }),
  // the composition of «Інше звання» is the one chosen in the card; PRIVATE here is only a placeholder
  {
    code: RANK_OTHER_CODE,
    army: 'інше звання',
    navy: 'інше звання',
    ageLimit: 60,
    composition: 'PRIVATE',
    legacy: true,
    custom: true,
  },
];

/** All ranks: the current ones (0…22 in order), then the old titles and «Інше звання» last. */
export const RANKS: readonly RankDef[] = [...CURRENT_RANKS, ...LEGACY_RANKS];

/** Every known rank code (what the card accepts). */
export const RANK_CODES: readonly number[] = RANKS.map((r) => r.code);

/** The compositions «Інше звання» can be (a conscript has no rank). */
export const CUSTOM_RANK_COMPOSITIONS: readonly CompositionKey[] = [
  'PRIVATE',
  'JUNIOR_NCO',
  'SENIOR_NCO',
  'HIGHER_NCO',
  'JUNIOR_OFFICER',
  'SENIOR_OFFICER',
  'HIGHER_OFFICER',
];

export const OFFICER_COMPOSITIONS: ReadonlySet<CompositionKey> = new Set([
  'JUNIOR_OFFICER',
  'SENIOR_OFFICER',
  'HIGHER_OFFICER',
]);

/** The longest title typed for «Інше звання». */
export const RANK_CUSTOM_MAX_LENGTH = 60;

export const COMPOSITION_LABELS: Record<CompositionKey, string> = {
  CONSCRIPT: 'призовник',
  PRIVATE: 'рядовий склад',
  JUNIOR_NCO: 'молодший сержантський і старшинський склад',
  SENIOR_NCO: 'старший сержантський і старшинський склад',
  HIGHER_NCO: 'вищий сержантський і старшинський склад',
  JUNIOR_OFFICER: 'молодший офіцерський склад',
  SENIOR_OFFICER: 'старший офіцерський склад',
  HIGHER_OFFICER: 'вищий офіцерський склад',
};

export function findRank(code: number | null | undefined): RankDef | undefined {
  if (code === null || code === undefined) return undefined;
  return RANKS.find((r) => r.code === code);
}

const refOf = (ref: RankRef | number | null | undefined): RankRef =>
  typeof ref === 'object' && ref !== null ? ref : { rankCode: ref ?? null };

export const isCustomRank = (code: number | null | undefined) => code === RANK_OTHER_CODE;

/**
 * The current rank the rules work by: a current rank itself, the equivalent of an old title;
 * undefined — no rank, an unknown code or «Інше звання» (its rules come from the chosen composition).
 */
export function effectiveRank(code: number | null | undefined): RankDef | undefined {
  const rank = findRank(code);
  if (!rank || rank.custom) return undefined;
  return rank.equivalent === undefined ? rank : findRank(rank.equivalent);
}

/** The composition of the person's rank: by the definition, for «Інше звання» — the one chosen in the card. */
export function rankComposition(ref: RankRef | number | null | undefined): CompositionKey | null {
  const r = refOf(ref);
  if (isCustomRank(r.rankCode)) return r.rankCustomComposition ?? null;
  return effectiveRank(r.rankCode)?.composition ?? null;
}

/** An officer rank (junior, senior or higher officers) — 6-digit VOS, the officers' list. */
export function isOfficerRank(ref: RankRef | number | null | undefined): boolean {
  const composition = rankComposition(ref);
  return !!composition && OFFICER_COMPOSITIONS.has(composition);
}

/** «призовник» (code 0): no rank yet. */
export function isConscriptRank(ref: RankRef | number | null | undefined): boolean {
  return rankComposition(ref) === 'CONSCRIPT';
}

/** The age limit for staying in the reserve; «Інше звання» — the limit of its composition. */
export function rankAgeLimit(ref: RankRef | number | null | undefined): number | null {
  const r = refOf(ref);
  if (!isCustomRank(r.rankCode)) return effectiveRank(r.rankCode)?.ageLimit ?? null;
  const composition = rankComposition(r);
  if (!composition) return null;
  return Math.max(...CURRENT_RANKS.filter((c) => c.composition === composition).map((c) => c.ageLimit));
}

/**
 * The place of a rank by seniority (bigger — higher) for sorting: an old title stands with its equivalent,
 * «Інше звання» with the lowest rank of its composition; null — no rank.
 */
export function rankSeniority(ref: RankRef | number | null | undefined): number | null {
  const r = refOf(ref);
  if (!isCustomRank(r.rankCode)) return effectiveRank(r.rankCode)?.code ?? null;
  const composition = rankComposition(r);
  return CURRENT_RANKS.find((c) => c.composition === composition)?.code ?? null;
}

/**
 * The printed title: the old titles as they are (never the equivalent), «Інше звання» — the title typed in the
 * card; '' for a conscript and no rank.
 */
export function rankTitle(code: number | null | undefined, navy = false, custom?: string | null): string {
  const rank = findRank(code);
  if (!rank || rank.code === 0) return '';
  if (rank.custom) return custom?.trim() || rank.army;
  return navy ? rank.navy : rank.army;
}

/** The printed title of the person's rank. */
export function rankTitleOf(ref: RankTitleRef): string {
  return rankTitle(ref.rankCode, ref.navy ?? false, ref.rankCustom);
}

/** The words of the composition of the person's rank (the hint under the field, the card). */
export function rankCompositionLabel(ref: RankRef | number | null | undefined): string {
  const composition = rankComposition(ref);
  return composition ? COMPOSITION_LABELS[composition] : '';
}
