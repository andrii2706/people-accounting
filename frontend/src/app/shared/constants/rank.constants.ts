import type { Option } from '../interfaces/common.interface';
import type { CompositionKey } from '../interfaces/dictionary.interface';

/** «Інше звання» (backend RANK_OTHER_CODE): a title from an old document typed by hand with its composition. */
export const RANK_OTHER_CODE = -99;

export const OFFICER_COMPOSITIONS: ReadonlySet<CompositionKey> = new Set([
  'JUNIOR_OFFICER',
  'SENIOR_OFFICER',
  'HIGHER_OFFICER',
]);

/** How many characters of the VOS a soldier, sergeant or petty officer has (officers — the whole 6 digits). */
export const VOS_SHORT_LENGTH = 3;

/** The headings of the rank list in the card. */
export const RANK_GROUP_CURRENT = 'Чинні звання';
export const RANK_GROUP_LEGACY = 'Старі звання (з документів)';
/** The item of «Інше звання» in the list. */
export const RANK_OTHER_LABEL = 'Інше звання…';

/** The compositions of «Інше звання» when the server does not send them (same as COMPOSITION_LABELS there). */
export const RANK_COMPOSITION_OPTIONS: Option<CompositionKey>[] = [
  { value: 'PRIVATE', label: 'рядовий склад' },
  { value: 'JUNIOR_NCO', label: 'молодший сержантський і старшинський склад' },
  { value: 'SENIOR_NCO', label: 'старший сержантський і старшинський склад' },
  { value: 'HIGHER_NCO', label: 'вищий сержантський і старшинський склад' },
  { value: 'JUNIOR_OFFICER', label: 'молодший офіцерський склад' },
  { value: 'SENIOR_OFFICER', label: 'старший офіцерський склад' },
  { value: 'HIGHER_OFFICER', label: 'вищий офіцерський склад' },
];
