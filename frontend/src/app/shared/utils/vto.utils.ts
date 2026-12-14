import { VTO_CONTACT_ROLES, VTO_MAX_COUNT, VTO_OWNERSHIP_FORMS } from '../constants/vto.constants';
import type {
  VtoContact,
  VtoContainerCounts,
  VtoContainers,
  VtoCountsForm,
  VtoEquipmentForm,
  VtoEquipmentInput,
  VtoRepairForm,
  VtoRepairRow,
  VtoRequisitesForm,
  VtoRequisitesInput,
  VtoSettingsView,
  VtoDeadlineView,
  VtoVehicleForm,
  VtoVehicleInput,
  VtoVehicleView,
} from '../interfaces/vto.interface';
import type { InfoRow } from '../interfaces/ui.interface';
import { isoToDisplay } from './date.utils';

const NUMBER = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3, useGrouping: false });

/** Thousand UAH as the statement prints it: «412,5»; no value — «—». */
export function formatThousands(value: number | null): string {
  return value === null || value === undefined ? '—' : NUMBER.format(value);
}

export type ConditionTone = 'ok' | 'warning' | 'danger';

/** Colour of a technical condition: fit — ok, needs a current / medium repair — warning, capital / unfit — danger. */
export function conditionTone(condition: string): ConditionTone {
  const c = condition.trim().toLowerCase();
  if (c === 'справний') return 'ok';
  if (c === 'непридатний' || c.includes('капітальн')) return 'danger';
  return 'warning';
}

/** Weekday as in «20 грудня — неділя». */
const WEEKDAY = [
  'неділя',
  'понеділок',
  'вівторок',
  'середа',
  'четвер',
  'п’ятниця',
  'субота',
] as const;

/** Weekday after «до» («радимо подати до п’ятниці»). */
const WEEKDAY_TO = [
  'неділі',
  'понеділка',
  'вівторка',
  'середи',
  'четверга',
  'п’ятниці',
  'суботи',
] as const;

const MONTH_GENITIVE = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
] as const;

const SENT_MARK = 'Після реєстрації й відправлення листа тут з’явиться позначка «подано».';

/**
 * The banner of the deadline: null when the statement is sent. When the 20th is a day off, it advises to submit
 * earlier («20 грудня — неділя, тож радимо подати до п’ятниці 18.12.2026. Після реєстрації …»).
 */
export function deadlineText(d: VtoDeadlineView): { heading: string; text: string } | null {
  if (d.sent) return null;
  const heading = `Відомість ВТО до ${isoToDisplay(d.deadline)} ще не подано`;
  if (d.submitBy === d.deadline) return { heading, text: SENT_MARK };
  const day = new Date(`${d.deadline}T00:00:00Z`);
  const submit = new Date(`${d.submitBy}T00:00:00Z`);
  return {
    heading,
    text:
      `${day.getUTCDate()} ${MONTH_GENITIVE[day.getUTCMonth()]} — ${WEEKDAY[day.getUTCDay()]}, ` +
      `тож радимо подати до ${WEEKDAY_TO[submit.getUTCDay()]} ${isoToDisplay(d.submitBy)}. ${SENT_MARK}`,
  };
}

/** The barrels of section 6 added up (canisters and pumps are not barrels). */
export function containersTotal(c: VtoContainerCounts): number {
  return c.barrels100to150 + c.barrels200to250 + c.barrels300to350 + c.barrels400to500;
}

/** An empty form for «Додати транспорт»: a vehicle is fit until told otherwise. */
export function emptyVehicleForm(): VtoVehicleForm {
  return {
    type: '',
    brand: '',
    plateNumber: '',
    technicalCondition: 'справний',
    manufactureYear: '',
    residualValue: '',
    acquiredAt: '',
    driverEmployeeId: '',
    notes: '',
  };
}

/** The form of «Редагувати» filled from the vehicle. */
export function vehicleToForm(v: VtoVehicleView): VtoVehicleForm {
  return {
    type: v.type,
    brand: v.brand,
    plateNumber: v.plateNumber,
    technicalCondition: v.technicalCondition,
    manufactureYear: v.manufactureYear === null ? '' : String(v.manufactureYear),
    residualValue: v.residualValue === null ? '' : String(v.residualValue).replace('.', ','),
    acquiredAt: v.acquiredAt ?? '',
    driverEmployeeId: v.driverEmployeeId ?? '',
    notes: v.notes,
  };
}

/** A number typed in the form («412,5», «1 200»); empty — null, not a number — NaN. */
export function parseDecimal(text: string): number | null {
  const t = text.replace(/\s/g, '').replace(',', '.');
  return t === '' ? null : Number(t);
}

/** The request body of the form: an emptied optional field is sent as null / '' so that a PATCH clears it. */
export function vehicleFormToInput(f: VtoVehicleForm): VtoVehicleInput {
  return {
    type: f.type.trim(),
    brand: f.brand.trim(),
    plateNumber: f.plateNumber.trim(),
    technicalCondition: f.technicalCondition.trim(),
    manufactureYear: parseDecimal(f.manufactureYear),
    residualValue: parseDecimal(f.residualValue),
    acquiredAt: f.acquiredAt || null,
    driverEmployeeId: f.driverEmployeeId || null,
    notes: f.notes.trim(),
  };
}

const COUNT_KEYS: (keyof VtoContainerCounts)[] = [
  'barrels100to150',
  'barrels200to250',
  'barrels300to350',
  'barrels400to500',
  'canisters',
  'handPumps',
];

/** A typed count: empty — 0; anything but a whole number — NaN (the form reports it). */
export function parseCount(text: string): number {
  const t = text.replace(/\s/g, '');
  return t === '' ? 0 : /^\d+$/.test(t) ? Number(t) : Number.NaN;
}

/** The validation message of a typed count; undefined when it is fine (empty is fine — 0). */
export function countError(text: string): string | undefined {
  const n = parseCount(text);
  return Number.isInteger(n) && n <= VTO_MAX_COUNT
    ? undefined
    : `Ціле число від 0 до ${VTO_MAX_COUNT}`;
}

const countText = (n: number) => String(n ?? 0);

function countsToForm(c: VtoContainerCounts): VtoCountsForm {
  return Object.fromEntries(COUNT_KEYS.map((k) => [k, countText(c[k])])) as VtoCountsForm;
}

function formToCounts(f: VtoCountsForm): VtoContainerCounts {
  return {
    barrels100to150: parseCount(f.barrels100to150),
    barrels200to250: parseCount(f.barrels200to250),
    barrels300to350: parseCount(f.barrels300to350),
    barrels400to500: parseCount(f.barrels400to500),
    canisters: parseCount(f.canisters),
    handPumps: parseCount(f.handPumps),
  };
}

/** The typed counts of a column as numbers, for the «усього» of the barrels. */
export function countsFormTotal(f: VtoCountsForm): number {
  const c = formToCounts(f);
  for (const k of COUNT_KEYS) if (!Number.isFinite(c[k])) c[k] = 0;
  return containersTotal(c);
}

/** The three heads in the fixed order: a missing one is an empty row with the default position. */
export function withAllContacts(contacts: VtoContact[]): VtoContact[] {
  return VTO_CONTACT_ROLES.map(
    ({ role, position }) =>
      contacts.find((c) => c.role === role) ?? {
        role,
        position,
        fullName: '',
        officePhone: '',
        address: '',
        mobilePhone: '',
      },
  );
}

const OWNERSHIP_TEXT = new RegExp(
  `^(${VTO_OWNERSHIP_FORMS.map((f) => f.value).join('|')})(?:\\s+власність)?\\s*(?:,\\s*(.*))?$`,
  'iu',
);

/**
 * Point 2 as stored («приватна власність, оптова торгівля») → the form of ownership and the branch. A text that does
 * not start with a known form (typed before the choice existed) is kept whole as the branch, the form left to choose.
 */
export function splitOwnershipForm(text: string): { ownership: string; industry: string } {
  const t = text.trim();
  const m = OWNERSHIP_TEXT.exec(t);
  return m
    ? { ownership: m[1].toLowerCase(), industry: (m[2] ?? '').trim() }
    : { ownership: '', industry: t };
}

/** «приватна» + «оптова торгівля» → «приватна власність, оптова торгівля» — what the statement prints in point 2. */
export function joinOwnershipForm(ownership: string, industry: string): string {
  return [ownership ? `${ownership} власність` : '', industry.trim()].filter(Boolean).join(', ');
}

export function settingsToRequisitesForm(s: VtoSettingsView): VtoRequisitesForm {
  return {
    tckId: s.tckId ?? '',
    ...splitOwnershipForm(s.ownershipForm),
    garageLocation: s.garageLocation,
    alertPhone: s.alertPhone,
    contacts: withAllContacts(s.contacts),
  };
}

/** PUT body of «Реквізити»: only the requisites — the server keeps «Тара та ремонт» as stored. */
export function requisitesToInput(f: VtoRequisitesForm): VtoRequisitesInput {
  return {
    tckId: f.tckId || null,
    ownershipForm: joinOwnershipForm(f.ownership, f.industry),
    garageLocation: f.garageLocation.trim(),
    alertPhone: f.alertPhone,
    // explicit fields: the form model objects carry the forms library's bookkeeping
    contacts: f.contacts.map((c) => ({
      role: c.role,
      officePhone: c.officePhone,
      mobilePhone: c.mobilePhone,
      position: c.position.trim(),
      fullName: c.fullName.trim(),
      address: c.address.trim(),
    })),
  };
}

export function settingsToEquipmentForm(s: VtoSettingsView): VtoEquipmentForm {
  return {
    available: countsToForm(s.containers.available),
    assigned: countsToForm(s.containers.assigned),
    repairs: s.repairs.map((r): VtoRepairForm => ({
      specialization: r.specialization,
      vehiclesCapital: countText(r.vehiclesCapital),
      vehiclesMedium: countText(r.vehiclesMedium),
      engines: countText(r.engines),
      units: countText(r.units),
      tires: countText(r.tires),
      repairPlaces: countText(r.repairPlaces),
    })),
  };
}

export function emptyRepairForm(): VtoRepairForm {
  return {
    specialization: '',
    vehiclesCapital: '0',
    vehiclesMedium: '0',
    engines: '0',
    units: '0',
    tires: '0',
    repairPlaces: '0',
  };
}

/**
 * PUT body of «Тара та ремонт»: only the containers and the repairs — the requisites (and the TCK / director the server
 * shows by default) are never sent back, so a save here does not store them as chosen.
 */
export function equipmentToInput(f: VtoEquipmentForm): VtoEquipmentInput {
  const containers: VtoContainers = {
    available: formToCounts(f.available),
    assigned: formToCounts(f.assigned),
  };
  const repairs: VtoRepairRow[] = f.repairs.map((r) => ({
    specialization: r.specialization.trim(),
    vehiclesCapital: parseCount(r.vehiclesCapital),
    vehiclesMedium: parseCount(r.vehiclesMedium),
    engines: parseCount(r.engines),
    units: parseCount(r.units),
    tires: parseCount(r.tires),
    repairPlaces: parseCount(r.repairPlaces),
  }));
  return { containers, repairs };
}

/** The vehicle not taken off the books the employee is assigned to; a malformed answer — none. */
export function assignedVehicleOf(list: unknown, employeeId: string): VtoVehicleView | null {
  if (!Array.isArray(list)) return null;
  return (
    (list as VtoVehicleView[]).find((v) => v.driverEmployeeId === employeeId && !v.disposedAt) ??
    null
  );
}

/** «Марка, номерний знак» of the assigned vehicle (machinery without a plate — the brand alone). */
export function assignedVehicleText(v: VtoVehicleView): string {
  return [v.brand, v.plateNumber].filter(Boolean).join(', ');
}

/** The «Закріплений транспорт» line of the card view: none without a vehicle; the value opens «Транспорт (ВТО)». */
export function assignedVehicleRows(v: VtoVehicleView | null): InfoRow[] {
  if (!v) return [];
  return [
    {
      label: 'Закріплений транспорт',
      value: assignedVehicleText(v),
      link: { path: '/vto/vehicles', queryParams: { entity: v.legalEntityId } },
      note: 'Змінюється на сторінці «Транспорт (ВТО)»',
    },
  ];
}

/** A vehicle taken off the books that no sent notice to the TCK reports yet (p. 15 — within 7 days). */
export function isDisposalUnreported(v: VtoVehicleView): boolean {
  return !!v.disposedAt && v.disposalNotice?.status !== 'SENT';
}

/** The vehicles the «Сформувати повідомлення ТЦК» of the page forms one letter for: not reported, no draft either. */
export function disposalsToReport(vehicles: VtoVehicleView[]): VtoVehicleView[] {
  return vehicles.filter((v) => isDisposalUnreported(v) && !v.disposalNotice);
}

/** The mark of a vehicle taken off the books in the table; null — on the books. */
export function disposalNoticeBadge(
  v: VtoVehicleView,
  today: string,
): { text: string; tone: 'ok' | 'warning' | 'danger' } | null {
  if (!v.disposedAt) return null;
  const notice = v.disposalNotice;
  if (notice?.status === 'SENT')
    return { text: `ТЦК повідомлено (лист № ${notice.number})`, tone: 'ok' };
  const due = v.disposalNoticeDue;
  const overdue = !!due && due < today;
  const term = due
    ? overdue
      ? ` · строк минув ${isoToDisplay(due)}`
      : ` · до ${isoToDisplay(due)}`
    : '';
  return {
    text: `${notice ? `Чернетка повідомлення № ${notice.number}` : 'Не повідомлено ТЦК'}${term}`,
    tone: overdue ? 'danger' : 'warning',
  };
}
