/**
 * Versions of an employee card: the snapshot of a card, what differs between two snapshots, how a snapshot reads
 * to a person, and the data of a card rebuilt from a snapshot (the lists for a past date, a restore).
 */
import { formatUa } from '../../../common/utils/dates.utils.js';
import { FAMILY_RELATION_LABELS } from '../../../military/dictionaries.js';
import { documentText } from '../../../military/employee-format.js';
import type { IsoDate } from '../../../shared/interfaces/common.interface.js';
import type {
  EmployeeSnapshot,
  SnapshotField,
  SnapshotListField,
  VersionChangeView,
  VersionSectionView,
} from '../../../shared/interfaces/employee-version.interface.js';
import { FIELD_LABELS } from '../../employees.constants.js';
import type { Employee } from '../../entities/employee.entity.js';
import { formatHistoryValue } from '../../utils/history.utils.js';
import { joinParts } from '../../utils/employee-text.utils.js';
import {
  LIST_MIRRORS,
  NOT_RESTORABLE,
  SNAPSHOT_LIST_FIELDS,
  VERSION_SECTIONS,
} from '../employee-versions.constants.js';
import { snapshotLacked } from './snapshot-defaults.utils.js';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const date = (v: unknown): IsoDate | null => (typeof v === 'string' && v ? v : null);
const LISTS = new Set<string>(SNAPSHOT_LIST_FIELDS);

/** Names of the TCKs and the legal entities by id, and the gender (for «одружений / одружена»). */
export interface SnapshotFormat {
  names: Map<string, string>;
}

/** The data of the card as it is now — what a version keeps. */
export function snapshotOf(e: Employee): EmployeeSnapshot {
  return {
    personnelNumber: str(e.personnelNumber),
    gender: e.gender,
    lastName: str(e.lastName),
    firstName: str(e.firstName),
    middleName: str(e.middleName),
    rnokpp: str(e.rnokpp),
    birthDate: date(e.birthDate),
    phone: str(e.phone),
    email: str(e.email),
    registeredAddress: str(e.registeredAddress),
    actualAddress: str(e.actualAddress),
    passportType: e.passportType === 'BOOK' ? 'BOOK' : 'ID_CARD',
    passportSeries: str(e.passportSeries),
    passportNumber: str(e.passportNumber),
    passportIssuedBy: str(e.passportIssuedBy),
    passportIssuedAt: date(e.passportIssuedAt),
    foreignPassportSeries: str(e.foreignPassportSeries),
    foreignPassportNumber: str(e.foreignPassportNumber),
    foreignPassportIssuedBy: str(e.foreignPassportIssuedBy),
    foreignPassportIssuedAt: date(e.foreignPassportIssuedAt),
    foreignPassportValidUntil: date(e.foreignPassportValidUntil),
    educationLevel: str(e.educationLevel),
    educationSpecialty: str(e.educationSpecialty),
    educationDocument: str(e.educationDocument),
    educationDocumentDate: date(e.educationDocumentDate),
    maritalStatus: e.maritalStatus ?? null,
    position: str(e.position),
    department: str(e.department),
    positionOrder: str(e.positionOrder),
    positionSince: date(e.positionSince),
    hireDate: date(e.hireDate),
    hireOrderDocName: str(e.hireOrderDocName),
    hireOrderNumber: str(e.hireOrderNumber),
    hireOrderDate: date(e.hireOrderDate),
    dismissalDate: date(e.dismissalDate),
    dismissalOrderDocName: str(e.dismissalOrderDocName),
    dismissalOrderNumber: str(e.dismissalOrderNumber),
    dismissalOrderDate: date(e.dismissalOrderDate),
    isDriver: !!e.isDriver,
    rulesAcknowledgedAt: date(e.rulesAcknowledgedAt),
    militaryRegistered: e.militaryRegistered !== false,
    registryNumber: str(e.registryNumber),
    rankCode: e.rankCode ?? null,
    rankCustom: e.rankCustom ?? null,
    rankCustomComposition: e.rankCustomComposition ?? null,
    navy: !!e.navy,
    vos: str(e.vos),
    trainingProfile: str(e.trainingProfile),
    accountingCategory: str(e.accountingCategory),
    servedInArmy: !!e.servedInArmy,
    legalEntityId: e.legalEntityId ?? null,
    tckId: e.tckId ?? null,
    tckName: e.tckId ? str(e.tck?.name) : '',
    tckRegisteredAt: date(e.tckRegisteredAt),
    fitness: str(e.fitness),
    fitnessBasis: str(e.fitnessBasis),
    fitnessDate: date(e.fitnessDate),
    nextVlkDate: date(e.nextVlkDate),
    reserved: !!e.reserved,
    specialAccountingCertificate: str(e.specialAccountingCertificate),
    reservationUntil: date(e.reservationUntil),
    reservedBy: e.reservedBy === 'OTHER' ? 'OTHER' : 'COMPANY',
    reservedByName: str(e.reservedByName),
    reservedByEdrpou: str(e.reservedByEdrpou),
    deferralConscriptionBasis: str(e.deferralConscriptionBasis),
    deferralMobilizationBasis: str(e.deferralMobilizationBasis),
    deferralUntil: date(e.deferralUntil),
    deferralUntilMobilizationEnd: !!e.deferralUntilMobilizationEnd,
    partTimeNotInQuota: !!e.partTimeNotInQuota,
    reserveTeamNumber: str(e.reserveTeamNumber),
    mobilizationOrderDate: date(e.mobilizationOrderDate),
    militaryServiceInfo: str(e.militaryServiceInfo),
    mobilizedAt: date(e.mobilizedAt),
    mobilizationReleaseOrder: str(e.mobilizationReleaseOrder),
    demobilizedAt: date(e.demobilizedAt),
    readmissionOrder: str(e.readmissionOrder),
    notes: str(e.notes),
    militaryDocuments: [...(e.militaryDocuments ?? [])]
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((d) => ({
        type: str(d.type),
        series: str(d.series),
        number: str(d.number),
        issuedBy: str(d.issuedBy),
        issuedAt: date(d.issuedAt),
        generatedDate: date(d.generatedDate),
        generatedTime: str(d.generatedTime),
      })),
    educations: [...(e.educations ?? [])]
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((d) => ({
        level: str(d.level),
        institution: str(d.institution),
        specialty: str(d.specialty),
        document: str(d.document),
        documentDate: date(d.documentDate),
      })),
    positions: [...(e.positions ?? [])]
      .sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
      .map((p) => ({
        position: str(p.position),
        department: str(p.department),
        since: date(p.since),
        orderDocName: str(p.orderDocName),
        orderNumber: str(p.orderNumber),
        orderDate: date(p.orderDate),
      })),
    familyMembers: [...(e.familyMembers ?? [])]
      .sort((a, b) => (a.birthDate ?? '').localeCompare(b.birthDate ?? ''))
      .map((f) => ({
        relation: f.relation,
        lastName: str(f.lastName),
        firstName: str(f.firstName),
        middleName: str(f.middleName),
        birthDate: date(f.birthDate),
      })),
  };
}

const same = (a: unknown, b: unknown) =>
  typeof a === 'object' || typeof b === 'object' ? JSON.stringify(a ?? null) === JSON.stringify(b ?? null) : a === b;

/** A mirror of a list is not a field of its own while one of the two cards has the list. */
function hiddenMirrors(a: EmployeeSnapshot, b: EmployeeSnapshot): Set<SnapshotField> {
  const hidden = new Set<SnapshotField>(['tckName']);
  for (const [list, mirrors] of Object.entries(LIST_MIRRORS) as [SnapshotListField, SnapshotField[]][]) {
    if (a[list]?.length || b[list]?.length) for (const m of mirrors) hidden.add(m);
  }
  return hidden;
}

/** The fields of the card (in the order of the card) whose values differ between two snapshots. */
export function changedFields(a: EmployeeSnapshot, b: EmployeeSnapshot): SnapshotField[] {
  const hidden = hiddenMirrors(a, b);
  return VERSION_SECTIONS.flatMap((s) => s.fields).filter((f) => !hidden.has(f) && !same(a[f], b[f]));
}

export const sameSnapshot = (a: EmployeeSnapshot, b: EmployeeSnapshot) => changedFields(a, b).length === 0;

const uaDate = (d: IsoDate | null) => (d ? formatUa(d) : '');

/** A value of a snapshot as a person reads it; '' for an empty one, a list — one line per entry. */
export function snapshotText(field: SnapshotField, s: EmployeeSnapshot, format: SnapshotFormat): string {
  switch (field) {
    case 'militaryDocuments':
      return s.militaryDocuments.map((d) => documentText(d)).join('\n');
    case 'educations':
      return s.educations
        .map((d) =>
          joinParts([
            d.level,
            d.institution,
            d.specialty && `спеціальність «${d.specialty}»`,
            d.document,
            d.documentDate && `від ${uaDate(d.documentDate)}`,
          ]),
        )
        .join('\n');
    case 'positions':
      return s.positions
        .map((p) =>
          joinParts([
            p.position,
            p.department,
            p.since && `з ${uaDate(p.since)}`,
            (p.orderNumber || p.orderDate) &&
              joinParts(
                [
                  p.orderDocName || 'наказ',
                  p.orderNumber && `№ ${p.orderNumber}`,
                  p.orderDate && `від ${uaDate(p.orderDate)}`,
                ],
                ' ',
              ),
          ]),
        )
        .join('\n');
    case 'familyMembers':
      return s.familyMembers
        .map((f) =>
          joinParts([
            `${FAMILY_RELATION_LABELS[f.relation] ?? f.relation} — ${joinParts([f.lastName, f.firstName, f.middleName], ' ')}`,
            uaDate(f.birthDate),
          ]),
        )
        .join('\n');
    case 'tckId':
      if (!s.tckId) return '';
      return s.tckName || format.names.get(s.tckId) || 'інший ТЦК';
    default: {
      const text = formatHistoryValue(field, s[field], format.names, s.gender);
      return text === '—' ? '' : text;
    }
  }
}

/** May the field be chosen in «Повернути попередні дані»? */
export const isRestorable = (field: SnapshotField) => !(field in NOT_RESTORABLE);

/** The card of a version, section by section, next to the card now: what differs is marked. */
export function versionSections(
  version: EmployeeSnapshot,
  current: EmployeeSnapshot,
  format: SnapshotFormat,
): VersionSectionView[] {
  const hidden = hiddenMirrors(version, current);
  const changed = new Set(changedFields(version, current));
  return VERSION_SECTIONS.map((section) => ({
    title: section.title,
    rows: section.fields
      .filter((f) => !hidden.has(f))
      .map((field) => {
        const lockedReason = changed.has(field) ? NOT_RESTORABLE[field] : undefined;
        return {
          field,
          label: FIELD_LABELS[field] ?? field,
          value: snapshotText(field, version, format),
          current: snapshotText(field, current, format),
          changed: changed.has(field),
          restorable: changed.has(field) && isRestorable(field),
          ...(lockedReason ? { lockedReason } : {}),
        };
      })
      // an empty field that did not change says nothing
      .filter((row) => row.changed || row.value !== ''),
  })).filter((section) => section.rows.length > 0);
}

/** «Було → стало»: what `next` changed compared with `previous`. */
export function versionChanges(
  previous: EmployeeSnapshot,
  next: EmployeeSnapshot,
  format: SnapshotFormat,
): VersionChangeView[] {
  return changedFields(previous, next).map((field) => ({
    field,
    label: FIELD_LABELS[field] ?? field,
    from: snapshotText(field, previous, format),
    to: snapshotText(field, next, format),
  }));
}

/**
 * The version in force on the date: the latest saved one among those that took effect on or before it.
 * Nothing that early — the earliest saved version, marked as not exact.
 */
export function pickAsOf<T extends { effectiveDate: string; number: number }>(
  versions: T[],
  on: IsoDate,
): { version: T; exact: boolean } | null {
  if (!versions.length) return null;
  const byNumber = [...versions].sort((a, b) => a.number - b.number);
  const inForce = byNumber.filter((v) => v.effectiveDate <= on);
  return inForce.length ? { version: inForce.at(-1)!, exact: true } : { version: byNumber[0], exact: false };
}

/**
 * The data of the card with the chosen fields taken from a version — in the shape of the request that saves a card
 * (UpdateEmployeeDto), so it passes the same checks as a save by hand.
 */
export function restorePayload(
  current: EmployeeSnapshot,
  version: EmployeeSnapshot,
  fields: SnapshotField[],
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...current };
  for (const field of fields) merged[field] = structuredClone(version[field]);
  // set by the server, never sent by a form
  delete merged.tckName;
  delete merged.legalEntityId;
  return merged;
}

/** Only the chosen fields of the checked request — what is actually saved. */
export function pickFields(payload: Record<string, unknown>, fields: SnapshotField[]): Record<string, unknown> {
  return Object.fromEntries(fields.filter((f) => f in payload).map((f) => [f, payload[f]]));
}

/**
 * The card as it was in a version, in the shape of the live card — for the lists on a past date. The identity
 * (id, legal entity, timestamps) stays of the live card; relations are plain copies, never saved. A field the version
 * was saved without (it appeared later, e.g. «Водій») is not known for that date: the live value is kept.
 */
export function employeeFromSnapshot(live: Employee, s: EmployeeSnapshot): Employee {
  const out = Object.assign(Object.create(Object.getPrototypeOf(live) as object) as Employee, live);
  const lacked = new Set<string>(snapshotLacked(s));
  for (const [key, value] of Object.entries(s)) {
    if (LISTS.has(key) || key === 'tckName' || key === 'legalEntityId' || lacked.has(key)) continue;
    (out as unknown as Record<string, unknown>)[key] = value;
  }
  out.tck = s.tckId
    ? live.tck?.id === s.tckId
      ? live.tck
      : ({ id: s.tckId, name: s.tckName } as Employee['tck'])
    : null;
  out.militaryDocuments = s.militaryDocuments.map((d, i) => ({ ...d, sortOrder: i })) as Employee['militaryDocuments'];
  out.educations = s.educations.map((d, i) => ({ ...d, sortOrder: i })) as Employee['educations'];
  out.positions = s.positions.map((p) => ({ ...p })) as Employee['positions'];
  out.familyMembers = s.familyMembers.map((f) => ({ ...f })) as Employee['familyMembers'];
  return out;
}
