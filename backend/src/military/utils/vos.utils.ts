import { normalizeVos } from '../employee-rules.js';
import { isConscriptRank, isOfficerRank, rankComposition } from '../ranks.js';
import type { RankRef } from '../../shared/interfaces/dictionary.interface.js';

/** How many characters of the VOS a soldier, sergeant or petty officer has (officers — the whole 6 digits). */
export const VOS_SHORT_LENGTH = 3;

/**
 * The VOS as it is printed, exported and saved for the person's rank: an officer keeps the whole code (6 digits),
 * the rank-and-file, sergeants and petty officers — only the first 3 characters (a longer code, e.g. «999097»
 * from 1C, is cut to «999»), a conscript has none. No rank — the code as it is. An old title follows its
 * equivalent, «Інше звання» — the chosen composition.
 */
export function vosForRank(vos: string | null | undefined, rank: RankRef): string {
  const value = normalizeVos(vos ?? '');
  if (!value) return '';
  if (isConscriptRank(rank)) return '';
  if (!rankComposition(rank) || isOfficerRank(rank)) return value;
  return value.slice(0, VOS_SHORT_LENGTH);
}

/** Whether the VOS is longer than the rank allows — the import notes that it was cut. */
export function vosCut(vos: string | null | undefined, rank: RankRef): boolean {
  const value = normalizeVos(vos ?? '');
  return !!value && !isConscriptRank(rank) && vosForRank(value, rank) !== value;
}
