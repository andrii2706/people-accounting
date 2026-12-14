import type {
  VtoContactRole,
  VtoContainerCounts,
  VtoDisposalBasis,
  VtoRepairRow,
} from '../shared/interfaces/vto.interface.js';

/** The statement is submitted twice a year: by 20 June (the first half-year) and by 20 December (the second). */
export const VTO_DEADLINE_DAY = 20;
export const VTO_DEADLINE_MONTHS = [6, 12] as const;

/** The reminders: from the 1st of the deadline month, and once more this many days before the 20th. */
export const VTO_REMIND_DAYS_BEFORE = 5;
/** notification_log kind of the reminders (one per legal entity and reminder day). */
export const VTO_REMINDER_KIND = 'VTO_DEADLINE';

/** The roles of section 4 in the order of the form, with the position offered by default. */
export const VTO_CONTACT_ROLES: VtoContactRole[] = ['HEAD', 'DEPUTY', 'HR'];
export const VTO_CONTACT_POSITIONS: Record<VtoContactRole, string> = {
  HEAD: 'Директор',
  DEPUTY: 'Головний інженер',
  HR: 'Начальник відділу кадрів',
};

export const VTO_CONTAINER_KEYS: (keyof VtoContainerCounts)[] = [
  'barrels100to150',
  'barrels200to250',
  'barrels300to350',
  'barrels400to500',
  'canisters',
  'handPumps',
];

/** The counts of a row of section 7 (a row with none of them and no specialization is not kept). */
export const VTO_REPAIR_COUNTS: Exclude<keyof VtoRepairRow, 'specialization'>[] = [
  'vehiclesCapital',
  'vehiclesMedium',
  'engines',
  'units',
  'tires',
  'repairPlaces',
];

/** Limits of the inputs (also the column sizes of the migration VtoTransport). */
export const VTO_LIMITS = {
  type: 100,
  brand: 200,
  plateNumber: 20,
  technicalCondition: 200,
  notes: 1000,
  ownershipForm: 300,
  garageLocation: 500,
  contactText: 300,
  repairs: 20,
  count: 100_000,
  residualValue: 1_000_000_000,
} as const;

/** The oldest year of manufacture accepted (vintage machinery exists). */
export const VTO_MIN_YEAR = 1900;

/**
 * Cyrillic letters of Ukrainian number plates that look like Latin ones: the same plate typed in the other layout
 * is the same vehicle (the plate itself is kept as it was typed).
 */
export const PLATE_LOOKALIKES: Record<string, string> = {
  А: 'A',
  В: 'B',
  Е: 'E',
  І: 'I',
  К: 'K',
  М: 'M',
  Н: 'H',
  О: 'O',
  Р: 'P',
  С: 'C',
  Т: 'T',
  Х: 'X',
};

export const VTO_VEHICLE_NOT_FOUND = 'Транспортний засіб не знайдено';
export const VTO_PLATE_TAKEN = 'Транспортний засіб з таким номерним знаком уже є в обліку цієї юридичної особи';
export const VTO_DRIVER_NOT_FOUND = 'Працівника не знайдено серед працівників цієї юридичної особи';
export const VTO_NO_TCK = 'Оберіть ТЦК, якому подається відомість, у реквізитах відомості ВТО';
export const VTO_NO_SNAPSHOT = 'У листі немає даних відомості ВТО — сформуйте відомість заново';

/**
 * p. 15 of the Regulation: the TCK is notified within this many days of a vehicle leaving the enterprise (sold,
 * written off, handed over) — the letter VTO_DISPOSAL_NOTICE.
 */
export const VTO_DISPOSAL_NOTICE_DAYS = 7;
/**
 * Disposals older than this are not reminded of (the inbox, the e-mail): a vehicle entered later with an old date of
 * disposal — for the statements of earlier dates — would otherwise stay «overdue» for ever. The table still marks it.
 */
export const VTO_DISPOSAL_WATCH_DAYS = 90;
/** notification_log kind of the e-mail reminder (one per vehicle and date of disposal). */
export const VTO_DISPOSAL_REMINDER_KIND = 'VTO_DISPOSAL';

/** How a vehicle left the enterprise, in the order of the choice. */
export const VTO_DISPOSAL_BASES: VtoDisposalBasis[] = ['SOLD', 'WRITTEN_OFF', 'TRANSFERRED'];
/** As the notice prints them. */
export const VTO_DISPOSAL_BASIS_LABELS: Record<VtoDisposalBasis, string> = {
  SOLD: 'продано',
  WRITTEN_OFF: 'списано',
  TRANSFERRED: 'передано',
};
/** The length of «to whom» (the name and the code of the new owner). */
export const VTO_DISPOSED_TO_MAX = 500;
/** Vehicles in one notice. */
export const VTO_DISPOSAL_MAX_VEHICLES = 100;

export const VTO_NOT_DISPOSED =
  'Повідомлення про відчуження формується лише про транспорт, знятий з обліку, — спершу вкажіть дату зняття з обліку';
export const VTO_NO_DISPOSAL_SNAPSHOT = 'У листі немає даних про відчужений транспорт — сформуйте повідомлення заново';
export const VTO_NO_TCK_DISPOSAL = 'Оберіть ТЦК у реквізитах відомості ВТО — повідомлення надсилається йому';
