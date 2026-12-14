import { fullName } from '../../../military/employee-format.js';
import type { IsoDate } from '../../../shared/interfaces/common.interface.js';
import type { RulesSheetRow } from '../../../shared/interfaces/employee-rules.interface.js';
import type { Employee } from '../../entities/employee.entity.js';
import { toMilitaryRecord } from '../../utils/employee-view.utils.js';
import { rulesDue } from './rules-warning.utils.js';

/** The rule of the card warning on a card: whom the sheet «усі не ознайомлені» lists. */
export function needsRulesAcknowledgement(e: Employee, date: IsoDate): boolean {
  return rulesDue(toMilitaryRecord(e), e.rulesAcknowledgedAt, date);
}

/** The rows of the acknowledgement sheet: by surname, with the date when it is known already. */
export function rulesSheetRows(employees: Employee[]): RulesSheetRow[] {
  return [...employees]
    .sort((a, b) => fullName(a).localeCompare(fullName(b), 'uk'))
    .map((e) => ({ fullName: fullName(e), acknowledgedAt: e.rulesAcknowledgedAt ?? null }));
}
