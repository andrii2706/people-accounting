import { getMetadataArgsStorage } from 'typeorm';
import { addMonths } from '../../common/utils/dates.utils.js';
import { Employee } from '../../employees/entities/employee.entity.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import { ANONYMISED_LAST_NAME, RETENTION_KEPT_COLUMNS } from '../retention.constants.js';

/** Cards dismissed before this day are past the term: «more than N full years ago». */
export function retentionCutoff(today: IsoDate, years: number): IsoDate {
  return addMonths(today, -12 * years);
}

/**
 * The values that replace the personal data of a card: every column except the kept ones goes back to its default
 * (an empty string, false, null…), read from the entity — a column added later is cleared too. The blind index of
 * the RNOKPP becomes null with it.
 */
export function anonymisedCard(): Partial<Employee> {
  const out: Record<string, unknown> = {};
  for (const c of getMetadataArgsStorage().columns) {
    if (c.target !== Employee || c.mode !== 'regular' || RETENTION_KEPT_COLUMNS.has(c.propertyName)) continue;
    const { default: fallback, nullable } = c.options ?? {};
    if (fallback !== undefined && typeof fallback !== 'function') out[c.propertyName] = fallback;
    else if (nullable) out[c.propertyName] = null;
    else out[c.propertyName] = '';
  }
  out['lastName'] = ANONYMISED_LAST_NAME;
  return out as Partial<Employee>;
}

/** An audit diff without the values: which fields changed stays, what they were does not. */
export function diffWithoutValues(diff: Record<string, [unknown, unknown]>): Record<string, [null, null]> {
  return Object.fromEntries(Object.keys(diff ?? {}).map((k) => [k, [null, null]]));
}

/** True when an audit diff still holds a value. */
export function diffHasValues(diff: Record<string, [unknown, unknown]> | null | undefined): boolean {
  return Object.values(diff ?? {}).some((pair) =>
    Array.isArray(pair) ? pair.some((v) => v !== null && v !== undefined) : pair !== null,
  );
}
