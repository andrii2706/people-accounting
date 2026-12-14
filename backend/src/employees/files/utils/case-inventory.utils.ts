import { formatUa } from '../../../common/utils/dates.utils.js';
import { LIST_GROUP_TITLES, LIST_GROUPS } from '../../../military/dictionaries.js';
import { fullName } from '../../../military/employee-format.js';
import { listGroup } from '../../../military/military-logic.js';
import type { IsoDate } from '../../../shared/interfaces/common.interface.js';
import type { ListGroup } from '../../../shared/interfaces/dictionary.interface.js';
import type { CaseInventoryGroup, CaseInventoryRow } from '../../../shared/interfaces/employee-file.interface.js';
import type { Employee } from '../../entities/employee.entity.js';
import { toMilitaryRecord } from '../../utils/employee-view.utils.js';
import { CASE_INVENTORY_NO_GROUP } from '../employee-files.constants.js';

/** Removed from the registration of the employer on the date: dismissed before it, or no longer registered. */
export function removedFromRegister(e: Employee, date: IsoDate): boolean {
  return !e.militaryRegistered || (!!e.dismissalDate && e.dismissalDate < date);
}

/** «Військовий квиток; тимчасове посвідчення» — the kinds of the documents in the card. */
export function documentKinds(e: Employee): string {
  const kinds = [...new Set((e.militaryDocuments ?? []).map((d) => d.type?.trim()).filter((t): t is string => !!t))];
  return kinds.length ? kinds.join('; ') : 'Військово-обліковий документ';
}

function removalNote(e: Employee, date: IsoDate): string {
  return [
    e.dismissalDate && e.dismissalDate < date ? `звільнено ${formatUa(e.dismissalDate)}` : '',
    !e.militaryRegistered ? 'знято з військового обліку' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

const groupTitle = (g: ListGroup) =>
  `Список персонального військового обліку ${LIST_GROUP_TITLES[g].replace(/,\s*$/, '')}`;

/**
 * The people with copies, as the inventory lists them: those on the registration — by the group of the lists
 * (п. 37), in the order of the groups, by surname; the removed — apart (п. 38).
 */
export function caseInventoryParts(
  employees: Employee[],
  copies: Map<string, number>,
  date: IsoDate,
): { groups: CaseInventoryGroup[]; removed: CaseInventoryRow[] } {
  const byName = [...employees]
    .filter((e) => (copies.get(e.id) ?? 0) > 0)
    .sort((a, b) => fullName(a).localeCompare(fullName(b), 'uk'));
  const row = (e: Employee, note = ''): CaseInventoryRow => ({
    fullName: fullName(e),
    documents: documentKinds(e),
    copies: copies.get(e.id) ?? 0,
    note,
  });
  const removed = byName.filter((e) => removedFromRegister(e, date)).map((e) => row(e, removalNote(e, date)));
  const kept = byName.filter((e) => !removedFromRegister(e, date));
  const groups: CaseInventoryGroup[] = LIST_GROUPS.map((g) => ({
    title: groupTitle(g),
    rows: kept.filter((e) => listGroup(toMilitaryRecord(e)) === g).map((e) => row(e)),
  }));
  const ungrouped = kept.filter((e) => listGroup(toMilitaryRecord(e)) === null).map((e) => row(e));
  if (ungrouped.length) groups.push({ title: CASE_INVENTORY_NO_GROUP, rows: ungrouped });
  return { groups: groups.filter((g) => g.rows.length), removed };
}
