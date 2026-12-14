import { isEmployedAt, isMobilizedAt, listGroup } from '../../../military/military-logic.js';
import type { IsoDate } from '../../../shared/interfaces/common.interface.js';
import type { MilitaryRecord, RecordWarning } from '../../../shared/interfaces/employee.interface.js';
import { RULES_NOT_ACKNOWLEDGED, RULES_NOT_ACKNOWLEDGED_MESSAGE } from '../employee-rules.constants.js';

/**
 * п. 34: the rules are brought to every person on the military registration of the employer under his signature.
 * On the registration here — working on the date, registered and in a group of the lists (a man without a rank has
 * the NO_RANK warning first); not while mobilized (he serves, the employer does not keep his registration then).
 */
export function rulesDue(r: MilitaryRecord, acknowledgedAt: IsoDate | null | undefined, date: IsoDate): boolean {
  if (acknowledgedAt) return false;
  if (!r.militaryRegistered || !isEmployedAt(r, date) || isMobilizedAt(r, date)) return false;
  return listGroup(r) !== null;
}

/** The card warning RULES_NOT_ACKNOWLEDGED, or none. */
export function rulesWarning(
  r: MilitaryRecord,
  acknowledgedAt: IsoDate | null | undefined,
  date: IsoDate,
): RecordWarning[] {
  return rulesDue(r, acknowledgedAt, date)
    ? [{ code: RULES_NOT_ACKNOWLEDGED, level: 'warning', message: RULES_NOT_ACKNOWLEDGED_MESSAGE }]
    : [];
}
