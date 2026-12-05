import type { SelectOption } from '../interfaces/ui.interface';
import {
  OFFICER_COMPOSITIONS,
  RANK_COMPOSITION_OPTIONS,
  RANK_GROUP_CURRENT,
  RANK_GROUP_LEGACY,
  RANK_OTHER_CODE,
  RANK_OTHER_LABEL,
  VOS_SHORT_LENGTH,
} from '../constants/rank.constants';
import type { CompositionKey, Rank } from '../interfaces/dictionary.interface';
import { normalizeVos } from '../validators/employee-rules';

/**
 * The rank rules work through the definitions of the dictionary (mirror of backend military/ranks.ts):
 * an old title by its equivalent, «Інше звання» by the composition chosen in the card — never by `code >= 12`.
 */
export type RankCode = number | string | null | undefined;

const codeOf = (code: RankCode): number | null =>
  code === null || code === undefined || code === '' ? null : Number(code);

export const isCustomRank = (code: RankCode) => codeOf(code) === RANK_OTHER_CODE;

const find = (ranks: readonly Rank[], code: number | null) =>
  code === null ? undefined : ranks.find((r) => r.code === code);

/** The current rank the rules work by; undefined — no rank, unknown, or «Інше звання». */
export function effectiveRank(ranks: readonly Rank[], code: RankCode): Rank | undefined {
  const rank = find(ranks, codeOf(code));
  if (!rank || rank.custom) return undefined;
  return rank.equivalent === undefined ? rank : find(ranks, rank.equivalent);
}

/** The composition of the rank; for «Інше звання» — the one chosen in the card. */
export function rankComposition(
  ranks: readonly Rank[],
  code: RankCode,
  customComposition?: string | null,
): CompositionKey | null {
  if (isCustomRank(code)) return (customComposition || null) as CompositionKey | null;
  return effectiveRank(ranks, code)?.composition ?? null;
}

export function isOfficerRank(
  ranks: readonly Rank[],
  code: RankCode,
  customComposition?: string | null,
): boolean {
  const composition = rankComposition(ranks, code, customComposition);
  return !!composition && OFFICER_COMPOSITIONS.has(composition);
}

/** The age limit of the rank; «Інше звання» — the limit of its composition; null — no rank (or no composition). */
export function rankAgeLimit(
  ranks: readonly Rank[],
  code: RankCode,
  customComposition?: string | null,
): number | null {
  if (!isCustomRank(code)) return effectiveRank(ranks, code)?.ageLimit ?? null;
  const limits = ranks
    .filter((r) => !r.legacy && r.composition === customComposition)
    .map((r) => r.ageLimit);
  return limits.length ? Math.max(...limits) : null;
}

/** «призовник» (code 0). */
export const isConscriptCode = (code: RankCode) => codeOf(code) === 0;

/** The words of the composition (the hint under the rank field). */
export function rankCompositionLabel(
  ranks: readonly Rank[],
  code: RankCode,
  customComposition?: string | null,
  options: readonly { value: string; label: string }[] = RANK_COMPOSITION_OPTIONS,
): string {
  if (isCustomRank(code)) return options.find((o) => o.value === customComposition)?.label ?? '';
  return effectiveRank(ranks, code)?.compositionLabel ?? '';
}

/**
 * The VOS as saved and printed for the rank: an officer — the whole code, a soldier / sergeant / petty
 * officer — the first 3 characters, a conscript — none; no rank yet — as typed.
 */
export function vosForRank(
  vos: string,
  ranks: readonly Rank[],
  code: RankCode,
  customComposition?: string | null,
): string {
  const value = normalizeVos(vos ?? '');
  if (!value || isConscriptCode(code)) return isConscriptCode(code) ? '' : value;
  const composition = rankComposition(ranks, code, customComposition);
  if (!composition || OFFICER_COMPOSITIONS.has(composition)) return value;
  return value.slice(0, VOS_SHORT_LENGTH);
}

/** The rank list of the card: «Чинні звання» (0…22) and «Старі звання» with «Інше звання…» last. */
export function rankSelectOptions(ranks: readonly Rank[], navy: boolean): SelectOption[] {
  return ranks.map((r) =>
    r.custom
      ? {
          value: String(r.code),
          label: RANK_OTHER_LABEL,
          hint: 'як у документі',
          group: RANK_GROUP_LEGACY,
        }
      : {
          value: String(r.code),
          label: navy ? r.navy : r.army,
          // an old title: what it is now (its composition shows under the field once chosen)
          hint: r.legacy ? `тепер — ${legacyEquivalentTitle(ranks, r, navy)}` : r.compositionLabel,
          group: r.legacy ? RANK_GROUP_LEGACY : RANK_GROUP_CURRENT,
        },
  );
}

function legacyEquivalentTitle(ranks: readonly Rank[], r: Rank, navy: boolean): string {
  const current = effectiveRank(ranks, r.code);
  return current ? (navy ? current.navy : current.army) : '';
}

/** The printed title of the rank; «Інше звання» — the title typed in the card. */
export function rankTitle(
  ranks: readonly Rank[],
  code: RankCode,
  navy = false,
  custom?: string | null,
): string {
  const rank = find(ranks, codeOf(code));
  if (!rank || rank.code === 0) return '';
  if (rank.custom) return custom?.trim() || rank.army;
  return navy ? rank.navy : rank.army;
}
