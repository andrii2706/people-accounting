import type { Employee } from '../../employees/entities/employee.entity.js';
import { toMilitaryRecord } from '../../employees/utils/employee-view.utils.js';
import { fullName, rankText, vosText } from '../../military/employee-format.js';
import { dutyCategory, isEmployedAt, isMobilizedAt, isReservedAt } from '../../military/military-logic.js';
import { hasDeferralAt } from '../../military/personal-list.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { ReservationCandidate } from '../../shared/interfaces/report.interface.js';

/**
 * «Кандидати на бронювання» on the date: employees working on it, on the military register as liable for military
 * service (duty category LIABLE — not conscripts, not reservists), not in service by mobilization, not reserved and
 * without a deferral in force. Sorted by name.
 */
export function reservationCandidates(
  employees: Employee[],
  date: IsoDate,
  mobilizationUntil: IsoDate | null,
): ReservationCandidate[] {
  return employees
    .filter((e) => {
      if (!e.militaryRegistered) return false;
      const r = toMilitaryRecord(e);
      return (
        isEmployedAt(r, date) &&
        dutyCategory(r) === 'LIABLE' &&
        !isMobilizedAt(r, date) &&
        !isReservedAt(r, date) &&
        !hasDeferralAt(e, date, mobilizationUntil)
      );
    })
    .map((e) => ({
      fullName: fullName(e),
      birthDate: e.birthDate,
      position: e.position,
      rank: rankText(e),
      vos: vosText(e),
      tckName: e.tck?.name ?? '',
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'uk'));
}
