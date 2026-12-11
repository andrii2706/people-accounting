/**
 * The statement of the military transport duty on a date — what is frozen into the letter (letter.params.vto) and
 * what the preview shows. The people come from the cards as they read on the date (the same cards as the lists:
 * ReportsService.cardsAsOf), so a statement for a past date never shows a later driver, address or rank.
 */
import { formatUa } from '../../common/utils/dates.utils.js';
import { orgLocation } from '../../documents/utils/vto-format.utils.js';
import { toMilitaryRecord } from '../../employees/utils/employee-view.utils.js';
import type { Employee } from '../../employees/entities/employee.entity.js';
import type { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import { fullName, rankText, vosText } from '../../military/employee-format.js';
import { dutyCategory, isConscript, isEmployedAt } from '../../military/military-logic.js';
import type { IsoDate } from '../../shared/interfaces/common.interface.js';
import type {
  VtoContact,
  VtoSnapshotInput,
  VtoStatementPerson,
  VtoStatementSnapshot,
  VtoStatementVehicle,
  VtoWarning,
  VtoWarningContext,
} from '../../shared/interfaces/vto.interface.js';
import { sortContacts } from './vto-settings.utils.js';
import { compareVehicles, vehicleOnDate } from './vto-vehicle.utils.js';

/** Works on the date: hired on or before it and not dismissed before it (a dismissal on the date — still works). */
export const worksOn = (card: Employee, date: IsoDate): boolean => isEmployedAt(toMilitaryRecord(card), date);

/** Marked «Водій (оператор, машиніст)» on the date and working then. */
export const isDriverOn = (card: Employee, date: IsoDate): boolean => !!card.isDriver && worksOn(card, date);

/** Liable for military service on the date (conscripts and reservists are not counted) — as the card shows it. */
export const isLiable = (card: Employee): boolean =>
  card.militaryRegistered !== false && dutyCategory(toMilitaryRecord(card)) === 'LIABLE';

/** The citizen part of a row of section 5: the rank as the lists print it, the address where he lives. */
export function statementPerson(card: Employee): VtoStatementPerson {
  return {
    fullName: fullName(card),
    birthYear: card.birthDate ? card.birthDate.slice(0, 4) : '',
    vos: vosText(card),
    rank: isConscript(card) ? '' : rankText(card),
    address: (card.actualAddress || card.registeredAddress || '').trim(),
  };
}

/** The person of a vehicle on the date: none assigned, or not working for the legal entity then — no person. */
function personOf(driverEmployeeId: string | null, cards: Map<string, Employee>, date: IsoDate) {
  const card = driverEmployeeId ? cards.get(driverEmployeeId) : undefined;
  return card && worksOn(card, date) ? statementPerson(card) : null;
}

/** The legal entity as the statement keeps it (the head's name as stored — the builder styles it). */
export function vtoOrg(
  e: Pick<
    LegalEntity,
    'fullName' | 'shortName' | 'edrpou' | 'address' | 'postalCode' | 'phone' | 'headPosition' | 'headName'
  >,
): VtoStatementSnapshot['org'] {
  return {
    fullName: e.fullName,
    shortName: e.shortName,
    edrpou: e.edrpou,
    address: e.address,
    postalCode: e.postalCode,
    phone: e.phone,
    headPosition: e.headPosition,
    headName: e.headName,
  };
}

/**
 * A head of section 4 as the statement prints it: a phone or an address not filled in is taken from the requisites
 * of the legal entity. A row without a person stays as it is (dashes).
 */
function contactWithFallback(c: VtoContact, org: VtoStatementSnapshot['org']): VtoContact {
  if (!c.fullName.trim()) return { ...c };
  const phone = org.phone?.trim() ?? '';
  return {
    ...c,
    officePhone: c.officePhone || phone,
    address: c.address || orgLocation(org),
    mobilePhone: c.mobilePhone || phone,
  };
}

/** The alert phone of the settings; none — the director's contact phone, his office phone, the legal entity's. */
function alertPhoneWithFallback(alertPhone: string, contacts: VtoContact[], org: VtoStatementSnapshot['org']) {
  const head = contacts.find((c) => c.role === 'HEAD');
  return alertPhone || head?.mobilePhone || head?.officePhone || org.phone?.trim() || '';
}

export function buildVtoSnapshot(input: VtoSnapshotInput): VtoStatementSnapshot {
  const { reportDate: date, settings } = input;
  const cards = new Map(input.cards.map((c) => [c.id, c]));
  const vehicles: VtoStatementVehicle[] = input.vehicles
    .filter((v) => vehicleOnDate(v, date))
    .sort(compareVehicles)
    .map((v) => ({
      type: v.type,
      brand: v.brand,
      plateNumber: v.plateNumber,
      technicalCondition: v.technicalCondition,
      manufactureYear: v.manufactureYear,
      residualValue: v.residualValue,
      person: personOf(v.driverEmployeeId, cards, date),
    }));
  const drivers = input.cards.filter((c) => isDriverOn(c, date));
  return {
    reportDate: date,
    tckName: input.tckName,
    org: { ...input.org },
    ownershipForm: settings.ownershipForm,
    garageLocation: settings.garageLocation,
    contacts: sortContacts(settings.contacts).map((c) => contactWithFallback(c, input.org)),
    alertPhone: alertPhoneWithFallback(settings.alertPhone, settings.contacts, input.org),
    vehicles,
    containers: structuredClone(settings.containers),
    repairs: settings.repairs.map((r) => ({ ...r })),
    driversTotal: drivers.length,
    driversLiable: drivers.filter(isLiable).length,
  };
}

/** What the preview warns about: nothing here blocks forming the statement except the missing TCK. */
export function vtoWarnings(snapshot: VtoStatementSnapshot, ctx: VtoWarningContext): VtoWarning[] {
  const date = snapshot.reportDate;
  const out: VtoWarning[] = [];
  const add = (code: VtoWarning['code'], message: string) => out.push({ code, message });
  if (!snapshot.tckName) {
    add('NO_TCK', 'Не обрано ТЦК, якому подається відомість — оберіть його в реквізитах відомості');
  }
  if (!snapshot.vehicles.length) {
    add(
      'NO_VEHICLES',
      `Станом на ${formatUa(date)} транспорту й техніки немає — буде сформовано «нульову» відомість із прочерками`,
    );
  }
  if (!snapshot.ownershipForm) add('NO_OWNERSHIP_FORM', 'Не вказано форму власності й галузь');
  if (!snapshot.contacts.some((c) => c.role === 'HEAD' && c.fullName)) {
    add('NO_HEAD_CONTACT', 'Не вказано керівника для оповіщення (розділ 4)');
  }
  if (!snapshot.alertPhone) add('NO_ALERT_PHONE', 'Не вказано телефон для оповіщення керівників');

  const cards = new Map(ctx.cards.map((c) => [c.id, c]));
  for (const v of ctx.vehicles.filter((x) => vehicleOnDate(x, date)).sort(compareVehicles)) {
    const label = [v.brand, v.plateNumber].filter(Boolean).join(' ') || v.type;
    if (!v.driverEmployeeId) {
      add('VEHICLE_WITHOUT_PERSON', `${label}: не закріплено працівника — графи про громадянина будуть з прочерками`);
      continue;
    }
    const card = cards.get(v.driverEmployeeId);
    if (!card || !worksOn(card, date)) {
      add(
        'PERSON_NOT_EMPLOYED',
        `${label}: закріплений працівник станом на ${formatUa(date)} не працює — графи про громадянина будуть з прочерками`,
      );
    } else if (isLiable(card) && !vosText(card)) {
      add('PERSON_WITHOUT_VOS', `${label}: у картці закріпленого працівника не вказано ВОС`);
    }
  }

  // marked as a driver later than the date (the card was changed after it): not counted on the date
  const later = ctx.liveDriverIds.filter((id) => {
    const card = cards.get(id);
    return !!card && worksOn(card, date) && !card.isDriver;
  }).length;
  if (later) {
    add(
      'DRIVERS_MARKED_LATER',
      `Позначку «Водій» поставлено пізніше за ${formatUa(date)} (працівн.: ${later}) — у відомості на цю дату їх не враховано. ` +
        'Якщо вони працювали водіями й тоді, позначте у картці «Водій» і вкажіть «Зміни діють з» — дату, з якої ' +
        'працівник водій (якщо позначка вже стоїть — зніміть її, збережіть картку й поставте знову)',
    );
  }
  return out;
}
