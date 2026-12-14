import { isElectronicDocType } from '../../military/employee-rules.js';
import { fullYears } from '../../common/utils/dates.utils.js';
import { fullName, vosText } from '../../military/employee-format.js';
import {
  dutyCategory,
  isEmployedAt,
  isMobilizedAt,
  isOnListsAt,
  isReservedAt,
  listGroup,
  recordWarnings,
} from '../../military/military-logic.js';
import { rankCompositionLabel, rankTitleOf } from '../../military/ranks.js';
import type { Employee } from '../entities/employee.entity.js';
import { rulesWarning } from '../rules/utils/rules-warning.utils.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type { MilitaryRecord, EmployeeDerived } from '../../shared/interfaces/employee.interface.js';

export function toMilitaryRecord(e: Employee): MilitaryRecord {
  const s = (v: string | null | undefined) => (v && v.trim() ? v : null);
  return {
    militaryRegistered: e.militaryRegistered,
    gender: e.gender,
    birthDate: e.birthDate,
    rankCode: e.rankCode,
    rankCustomComposition: e.rankCustomComposition ?? null,
    navy: e.navy,
    hireDate: e.hireDate,
    dismissalDate: e.dismissalDate,
    reserveTeamNumber: s(e.reserveTeamNumber),
    mobilizationOrderDate: e.mobilizationOrderDate,
    reserved: e.reserved,
    reservationBasis: s(e.reservationBasis),
    reservationUntil: e.reservationUntil,
    reservedBy: e.reservedBy,
    specialAccountingCertificate: s(e.specialAccountingCertificate),
    deferralUntil: e.deferralUntil,
    nextVlkDate: e.nextVlkDate,
    mobilizedAt: e.mobilizedAt,
    demobilizedAt: e.demobilizedAt,
    registryNumber: s(e.registryNumber),
    tckId: e.tckId,
    militaryDocNumber: s((e.militaryDocuments ?? []).find((d) => d.number?.trim())?.number),
    hasMilitaryDocument: (e.militaryDocuments ?? []).some((d) => d.type?.trim() || d.series?.trim()),
    hasElectronicDocument: (e.militaryDocuments ?? []).some((d) => isElectronicDocType(d.type)),
    trainingProfile: s(e.trainingProfile),
  };
}

export function deriveEmployee(e: Employee, date: IsoDate, alertDays = 30): EmployeeDerived {
  const r = toMilitaryRecord(e);
  return {
    fullName: fullName(e),
    age: fullYears(e.birthDate, date),
    rankTitle: rankTitleOf(e),
    compositionLabel: rankCompositionLabel(e),
    vosText: vosText(e),
    dutyCategory: e.militaryRegistered ? dutyCategory(r) : null,
    listGroup: e.militaryRegistered ? listGroup(r) : null,
    employed: isEmployedAt(r, date),
    onLists: isOnListsAt(r, date),
    mobilized: isMobilizedAt(r, date),
    reserved: isReservedAt(r, date),
    // п. 34: the rules of military registration under signature — a fact of the employer, not of the record itself
    warnings: [...recordWarnings(r, date, alertDays), ...rulesWarning(r, e.rulesAcknowledgedAt, date)],
  };
}
