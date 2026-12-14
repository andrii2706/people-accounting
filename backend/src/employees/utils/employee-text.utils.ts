import { formatUa } from '../../common/utils/dates.utils.js';
import type { Employee } from '../entities/employee.entity.js';

/** «2026-10-28» → «28.10.2026 р.»; empty for no date. */
export const dateUa = (d: string | null | undefined) => (d ? `${formatUa(d)} р.` : '');

/** Joins the non-empty parts. */
export const joinParts = (parts: (string | false | null | undefined)[], sep = ', ') => parts.filter(Boolean).join(sep);

export function deferralText(e: Employee): string {
  const until = e.deferralUntilMobilizationEnd
    ? 'до завершення мобілізації'
    : e.deferralUntil
      ? `до ${dateUa(e.deferralUntil)}`
      : '';
  return joinParts([e.deferralConscriptionBasis, e.deferralMobilizationBasis, until]);
}

/** Reserved by another legal entity: the mark plus whatever details are filled in (all optional). */
export function otherReservationText(
  e: Pick<Employee, 'reservedByName' | 'reservedByEdrpou' | 'reservationUntil' | 'specialAccountingCertificate'>,
): string {
  return joinParts([
    'заброньований іншою юридичною особою',
    e.reservedByName?.trim()
      ? `${e.reservedByName.trim()}${e.reservedByEdrpou ? ` (ЄДРПОУ ${e.reservedByEdrpou})` : ''}`
      : e.reservedByEdrpou
        ? `ЄДРПОУ ${e.reservedByEdrpou}`
        : '',
    e.reservationUntil ? `до ${dateUa(e.reservationUntil)}` : '',
    e.specialAccountingCertificate ? `посвідчення № ${e.specialAccountingCertificate}` : '',
  ]);
}

export function reservationText(e: Employee): string {
  if (!e.reserved) return '';
  if (e.reservedBy === 'OTHER') return otherReservationText(e);
  return joinParts([
    e.reservationUntil ? `до ${dateUa(e.reservationUntil)}` : '',
    e.specialAccountingCertificate ? `посвідчення № ${e.specialAccountingCertificate}` : '',
  ]);
}

export const educationsText = (e: Employee) =>
  [...(e.educations ?? [])]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((d) =>
      joinParts([
        d.level,
        d.institution,
        d.specialty,
        d.document,
        d.documentDate ? `від ${dateUa(d.documentDate)}` : '',
      ]),
    )
    .join('; ');

export const positionsText = (e: Employee) =>
  [...(e.positions ?? [])]
    .sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
    .map((p) =>
      joinParts([
        p.position,
        p.department,
        p.since ? `з ${dateUa(p.since)}` : '',
        p.orderNumber ? `№ ${p.orderNumber}` : '',
      ]),
    )
    .join('; ');

/**
 * The marks typed as an apostrophe: ' ’ ʼ and the look-alikes that come from other keyboards and from 1С
 * (‘ ` ´ ʹ ′).
 */
const APOSTROPHES = "'’ʼ‘`´ʹ′";
const SPLIT = new RegExp(`([-\\s${APOSTROPHES}])`, 'u');
const IS_APOSTROPHE = new RegExp(`^[${APOSTROPHES}]$`, 'u');
/** A capital right after an apostrophe inside a word («Мар’Янович»); a quote before a word is not touched. */
const CAPITAL_AFTER_APOSTROPHE = new RegExp(`(\\p{L})([${APOSTROPHES}])(\\p{Lu})`, 'gu');

/**
 * «шевченко-ковальська» → «Шевченко-Ковальська» (like UPPER(MID(...,1,1)) in the formulas): a capital after a space
 * or a hyphen; after an apostrophe the letter is always small («В’ячеслав», «Мар’янович», «Сем’ян-М’ясоїд»).
 */
export function capitalizeName(value: string) {
  return value
    .split(SPLIT)
    .map((part, i, parts) => {
      if (!part.length || !/\p{L}/u.test(part.charAt(0))) return part;
      const afterApostrophe = i > 1 && IS_APOSTROPHE.test(parts[i - 1] ?? '') && /\p{L}$/u.test(parts[i - 2] ?? '');
      return (afterApostrophe ? part.charAt(0).toLowerCase() : part.charAt(0).toUpperCase()) + part.slice(1);
    })
    .join('');
}

/** A name or a text saved before the fix: «Мар’Янович» → «Мар’янович» (a capital right after an apostrophe). */
export function fixApostropheCase(value: string) {
  return value.replace(
    CAPITAL_AFTER_APOSTROPHE,
    (_, before: string, apostrophe: string, letter: string) => before + apostrophe + letter.toLowerCase(),
  );
}

/** The surname, the name and the patronymic of a person (an employee, a family member) — see capitalizeName. */
export function capitalizeNames<T extends { lastName?: unknown; firstName?: unknown; middleName?: unknown }>(p: T): T {
  const out = { ...p };
  for (const key of ['lastName', 'firstName', 'middleName'] as const) {
    if (typeof out[key] === 'string') (out as Record<string, unknown>)[key] = capitalizeName(out[key] as string);
  }
  return out;
}

/** «Прізвище Ім’я По батькові». */
export const employeeFullName = (e: Employee) => `${e.lastName} ${e.firstName} ${e.middleName}`.trim();

/** «Зразкова М. І.» — for the journal of the quota recalculations. */
export function shortName(e: Pick<Employee, 'lastName' | 'firstName' | 'middleName'>): string {
  const initial = (s: string) => (s ? `${s.charAt(0).toUpperCase()}.` : '');
  return joinParts([e.lastName, joinParts([initial(e.firstName), initial(e.middleName)], ' ')], ' ');
}

/**
 * Why the quota is recalculated after the card changed — '' when nothing the quota depends on changed
 * (employment, gender, registration, reservation, mobilization, part-time, legal entity).
 */
export function quotaReason(before: Employee, after: Employee): string {
  const who = shortName(after);
  if (before.legalEntityId !== after.legalEntityId) return `Переведено до іншої юрособи: ${who}`;
  if (!before.dismissalDate && after.dismissalDate) return `Звільнено: ${who}`;
  if (before.dismissalDate && !after.dismissalDate) return `Скасовано звільнення: ${who}`;
  if (!before.reserved && after.reserved) return `Заброньовано: ${who}`;
  if (before.reserved && !after.reserved) return `Знято бронювання: ${who}`;
  const keys: (keyof Employee)[] = [
    'hireDate',
    'dismissalDate',
    'gender',
    'militaryRegistered',
    'rankCode',
    'rankCustomComposition',
    'reserveTeamNumber',
    'reservedBy',
    'reservationUntil',
    'mobilizedAt',
    'demobilizedAt',
    'partTimeNotInQuota',
    'birthDate',
  ];
  return keys.some((k) => before[k] !== after[k]) ? `Змінено облікові дані: ${who}` : '';
}
