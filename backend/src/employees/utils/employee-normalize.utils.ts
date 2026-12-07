import { fieldErrors } from '../../common/validators/validators.js';
import { EDUCATION_LEVELS } from '../../military/dictionaries.js';
import { isConscript } from '../../military/military-logic.js';
import { CUSTOM_RANK_COMPOSITIONS, isConscriptRank, isCustomRank } from '../../military/ranks.js';
import { vosForRank } from '../../military/utils/vos.utils.js';
import type { FieldError } from '../../shared/interfaces/common.interface.js';
import type { EmployeePosition } from '../entities/employee-position.entity.js';
import type { Employee } from '../entities/employee.entity.js';
import { dateUa, joinParts } from './employee-text.utils.js';

/**
 * «Інше звання» keeps its title (trimmed) and composition — both required; any other rank clears them.
 * The VOS of a soldier, sergeant or petty officer is kept as its first 3 characters (a 6-digit code from 1C is
 * cut, not rejected); a conscript keeps what was typed (it is never printed).
 */
export function applyRank(e: Employee) {
  if (!isCustomRank(e.rankCode)) {
    e.rankCustom = null;
    e.rankCustomComposition = null;
  } else {
    e.rankCustom = e.rankCustom?.trim() || null;
    const errors: FieldError[] = [];
    if (!e.rankCustom) errors.push({ field: 'rankCustom', message: 'Вкажіть звання, як у документі' });
    if (!e.rankCustomComposition || !CUSTOM_RANK_COMPOSITIONS.includes(e.rankCustomComposition))
      errors.push({ field: 'rankCustomComposition', message: 'Оберіть склад' });
    if (errors.length) throw fieldErrors(errors);
  }
  if (e.vos && !isConscriptRank(e)) e.vos = vosForRank(e.vos, e);
}

/**
 * Reservation is used only when "Заброньований" is chosen explicitly: then its term is required
 * (same rule as on the frontend), otherwise the reservation data is cleared.
 */
export function applyReservation(e: Employee) {
  // «пункт, розділ, номер переліку» is no longer kept (feedback 28.10.2026)
  e.reservationBasis = '';
  if (e.reserved && isConscript(e)) e.reserved = false;
  if (!e.reserved) {
    e.reserved = false;
    e.reservationBasis = '';
    e.reservationUntil = null;
    e.specialAccountingCertificate = '';
    e.reservedBy = 'COMPANY';
    e.reservedByName = '';
    e.reservedByEdrpou = '';
    return;
  }
  // reserved by another legal entity: the mark is enough, name / EDRPOU / term / certificate are optional
  if (e.reservedBy === 'OTHER') return;
  e.reservedBy = 'COMPANY';
  e.reservedByName = '';
  e.reservedByEdrpou = '';
  if (!e.reservationUntil) throw fieldErrors([{ field: 'reservationUntil', message: 'Вкажіть строк бронювання' }]);
}

/** A deferral «до завершення мобілізації» has no fixed date. */
export function applyDeferral(e: Employee) {
  // a reserved employee has no deferral (feedback 30.10.2026)
  if (e.reserved) {
    e.deferralConscriptionBasis = '';
    e.deferralMobilizationBasis = '';
    e.deferralUntil = null;
    e.deferralUntilMobilizationEnd = false;
    e.partTimeNotInQuota = false;
    e.nextVlkDate = null;
    return;
  }
  // one kind only: from conscript service OR from conscription during mobilization
  if (e.deferralConscriptionBasis?.trim() && e.deferralMobilizationBasis?.trim()) {
    throw fieldErrors([
      {
        field: 'deferralMobilizationBasis',
        message: 'Оберіть один вид відстрочки: від строкової служби або від мобілізації',
      },
    ]);
  }
  // «до завершення мобілізації» is only for the deferral from mobilization
  if (!e.deferralMobilizationBasis?.trim()) e.deferralUntilMobilizationEnd = false;
  if (e.deferralUntilMobilizationEnd) e.deferralUntil = null;
  // the next ВЛК is tracked only for a deferral
  const hasDeferral = !!(e.deferralConscriptionBasis?.trim() || e.deferralMobilizationBasis?.trim());
  // «сумісник — не в квоті» is a mark of a person with a deferral
  if (!hasDeferral) e.partTimeNotInQuota = false;
  if (!hasDeferral && !e.deferralUntil && !e.deferralUntilMobilizationEnd) e.nextVlkDate = null;
}

/** The latest position (by date) is the current one; its data is mirrored into the employee card. */
/**
 * The hiring is typed once: the position the person was hired for (the earliest one) takes the date and the
 * order of the hiring. A card without a hiring date keeps what its first position says.
 */
export function hireIntoFirstPosition(e: Employee) {
  if (!e.hireDate) return;
  const first = [...(e.positions ?? [])].sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))[0];
  if (!first) return;
  first.since = e.hireDate;
  first.orderDocName = e.hireOrderDocName ?? '';
  first.orderNumber = e.hireOrderNumber ?? '';
  first.orderDate = e.hireOrderDate ?? null;
}

export function applyPositions(e: Employee) {
  hireIntoFirstPosition(e);
  const positions = [...(e.positions ?? [])].sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''));
  const current = positions.at(-1);
  if (!current) return;
  e.position = current.position;
  e.department = current.department ?? '';
  e.positionSince = current.since ?? null;
  e.positionOrder = positionOrderText(current);
}

/** The order of an appointment as the card keeps it: «наказ № 6к від 29.06.2026 р.». */
export function positionOrderText(p: Pick<EmployeePosition, 'orderDocName' | 'orderNumber' | 'orderDate'>): string {
  return joinParts(
    [
      p.orderDocName || p.orderNumber || p.orderDate ? p.orderDocName || 'наказ' : '',
      p.orderNumber ? `№ ${p.orderNumber}` : '',
      p.orderDate ? `від ${dateUa(p.orderDate)}` : '',
    ],
    ' ',
  );
}

/** The highest level (by the dictionary order) is mirrored into the card fields — lists, import, documents. */
export function applyEducations(e: Employee) {
  const list = e.educations ?? [];
  const rank = (level: string) => {
    const i = (EDUCATION_LEVELS as readonly string[]).indexOf(level);
    return i < 0 ? EDUCATION_LEVELS.length : i;
  };
  const best = [...list].sort(
    (a, b) => rank(a.level) - rank(b.level) || (b.documentDate ?? '').localeCompare(a.documentDate ?? ''),
  )[0];
  e.educationLevel = best?.level ?? '';
  e.educationSpecialty = best?.specialty ?? '';
  e.educationDocument = best ? joinParts([best.institution, best.document], ', ') : '';
  e.educationDocumentDate = best?.documentDate ?? null;
}
