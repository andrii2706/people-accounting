import type { IsoDate } from './common.interface.js';
import type { LetterStatus } from './letter.interface.js';
import type { Employee } from '../../employees/entities/employee.entity.js';

/**
 * Military transport duty (військово-транспортний обов'язок, ВТО) — the Regulation approved by CMU resolution
 * No. 1921 of 28.12.2000 (as amended by No. 405 of 17.06.2015), p. 15 and its Annex 1: the statement on the
 * vehicles and machinery and on the people who work on them, submitted to the TCK by 20 June and by 20 December.
 */

/** One row of section 4: the heads to be notified (director, deputy / chief engineer, head of HR). */
export type VtoContactRole = 'HEAD' | 'DEPUTY' | 'HR';

export interface VtoContact {
  role: VtoContactRole;
  /** «Директор», «Головний інженер», «Начальник відділу кадрів». */
  position: string;
  fullName: string;
  officePhone: string;
  /** Place of residence or registration. */
  address: string;
  mobilePhone: string;
}

/** Section 6: metal containers and refuelling equipment — «наявність» and «призначено» for each kind. */
export interface VtoContainerCounts {
  barrels100to150: number;
  barrels200to250: number;
  barrels300to350: number;
  barrels400to500: number;
  canisters: number;
  handPumps: number;
}

export interface VtoContainers {
  available: VtoContainerCounts;
  assigned: VtoContainerCounts;
}

/** Section 7: one row of the repair capabilities (units per year). */
export interface VtoRepairRow {
  specialization: string;
  vehiclesCapital: number;
  vehiclesMedium: number;
  engines: number;
  units: number;
  tires: number;
  /** Number of repair places at the enterprise. */
  repairPlaces: number;
}

/** The settings of the statement of one legal entity (edited on the «Транспорт (ВТО)» page). */
export interface VtoSettingsView {
  legalEntityId: string;
  /** The TCK the statement is addressed to (where the enterprise is located). */
  tckId: string | null;
  /** «приватна власність», «державна власність»…; and the branch. */
  ownershipForm: string;
  /** Actual location of the garage (where the vehicles are kept); empty — «відсутній». */
  garageLocation: string;
  contacts: VtoContact[];
  /** The phone for notifying the heads during mobilization measures. */
  alertPhone: string;
  containers: VtoContainers;
  repairs: VtoRepairRow[];
  /** Which values the page shows are filled in at read time (nothing chosen yet), not stored. */
  defaults: VtoSettingsDefaultsView;
}

/** The defaults of the settings filled in at read time — the page marks them «підставлено автоматично». */
export interface VtoSettingsDefaultsView {
  /** No TCK chosen: the main TCK of the legal entity is shown. */
  tck: boolean;
  /** No director among the heads: the one of the requisites of the legal entity is shown. */
  headContact: boolean;
}

/** A vehicle or a piece of machinery, including trailers (section 5). */
export interface VtoVehicleView {
  id: string;
  legalEntityId: string;
  /** «Легковий автомобіль», «Вантажний автомобіль», «Автобус», «Причіп», «Трактор»… */
  type: string;
  brand: string;
  plateNumber: string;
  /** «справний», «потребує поточного ремонту»… */
  technicalCondition: string;
  manufactureYear: number | null;
  /** Residual (balance) value, thousand UAH. */
  residualValue: number | null;
  /** Since when the enterprise has it (null — always had). */
  acquiredAt: IsoDate | null;
  /** Sold / written off / handed over — from this date it is not in the statement. */
  disposedAt: IsoDate | null;
  /** How it left the enterprise (for the notice to the TCK); null — not said. */
  disposalBasis: VtoDisposalBasis | null;
  /** To whom it was handed over: the name and the code of the new owner (empty — not said / written off). */
  disposedTo: string;
  /**
   * The «Повідомлення про відчуження» letter covering this disposal: the sent one, otherwise the latest draft; null —
   * none formed (or the vehicle is on the books). Filled in by VtoService.vehicles.
   */
  disposalNotice: VtoDisposalNoticeRef | null;
  /** The last day of the 7-day term of the notice while no sent notice covers the disposal; null otherwise. */
  disposalNoticeDue: IsoDate | null;
  /** The employee working on it (a driver, operator, machinist). */
  driverEmployeeId: string | null;
  driverName: string;
  notes: string;
}

/** Section 5, the citizen part of a row — taken from the employee's card as of the statement date. */
export interface VtoStatementPerson {
  fullName: string;
  birthYear: string;
  vos: string;
  rank: string;
  /** Place of residence. */
  address: string;
}

export interface VtoStatementVehicle {
  type: string;
  brand: string;
  plateNumber: string;
  technicalCondition: string;
  manufactureYear: number | null;
  residualValue: number | null;
  person: VtoStatementPerson | null;
}

/**
 * Everything the statement prints, frozen into the letter when it is formed (letter.params.vto, encrypted — see
 * vto-letter.utils): a later change of the vehicles or of the cards does not change a statement already formed.
 */
export interface VtoStatementSnapshot {
  reportDate: IsoDate;
  tckName: string;
  org: {
    fullName: string;
    shortName: string;
    edrpou: string;
    address: string;
    postalCode: string;
    /**
     * The phone of the requisites: what section 4 falls back to when a phone of a head or the alert phone is not
     * filled in. Absent in the statements frozen before it was added.
     */
    phone?: string;
    headPosition: string;
    /** «Ірина ПАСЛАВСЬКА» style is made by the builder; here the full name as stored. */
    headName: string;
  };
  ownershipForm: string;
  garageLocation: string;
  contacts: VtoContact[];
  alertPhone: string;
  vehicles: VtoStatementVehicle[];
  containers: VtoContainers;
  repairs: VtoRepairRow[];
  /** All employees marked as drivers (operators, machinists) working on the date. */
  driversTotal: number;
  /** Of them — persons liable for military service (duty category LIABLE). */
  driversLiable: number;
}

/** What the letter shows of its statement in the lists and the UI (no personal data: letter.params.vtoSummary). */
export interface VtoStatementSummary {
  reportDate: IsoDate;
  /** Vehicles and machinery in the statement. */
  vehicles: number;
  driversTotal: number;
  driversLiable: number;
  tckName: string;
}

/** What the preview tells the user before the statement is formed (nothing blocks forming but the TCK). */
export type VtoWarningCode =
  | 'NO_TCK'
  | 'NO_VEHICLES'
  | 'NO_OWNERSHIP_FORM'
  | 'NO_HEAD_CONTACT'
  | 'NO_ALERT_PHONE'
  | 'VEHICLE_WITHOUT_PERSON'
  | 'PERSON_NOT_EMPLOYED'
  | 'PERSON_WITHOUT_VOS'
  | 'DRIVERS_MARKED_LATER';

export interface VtoWarning {
  code: VtoWarningCode;
  /** In Ukrainian, ready to show. */
  message: string;
}

/** «Переглянути» before forming: what the statement on the date would hold, not saved anywhere. */
export interface VtoPreview {
  snapshot: VtoStatementSnapshot;
  warnings: VtoWarning[];
}

/** The half-year a statement belongs to and its deadline (20 June / 20 December). */
export interface VtoPeriod {
  /** 1 January / 1 July. */
  from: IsoDate;
  /** 30 June / 31 December. */
  to: IsoDate;
  /** 20 June / 20 December — the statutory deadline. */
  deadline: IsoDate;
  /** The deadline, or the last working day before it when the 20th is a Saturday or a Sunday. */
  submitBy: IsoDate;
}

/** The latest «Відомість ВТО» letter of a half-year. */
export interface VtoLetterRef {
  id: string;
  number: string;
  date: IsoDate;
  status: LetterStatus;
  reportDate: IsoDate | null;
}

/** The banner of the «Відомості» tab: the nearest deadline and whether the statement of its half-year was sent. */
export interface VtoDeadlineView extends VtoPeriod {
  /** Days from today to `submitBy` (0 — today, negative never: the nearest deadline is never in the past). */
  daysLeft: number;
  /** A letter «Відомість ВТО» with a report date in the half-year is marked sent. */
  sent: boolean;
  /** The sent one when there is one, otherwise the latest draft of the half-year. */
  lastLetter: VtoLetterRef | null;
}

/** What the statement on a date is made of (vto-snapshot.utils). */
export interface VtoSnapshotInput {
  reportDate: IsoDate;
  /** The legal entity as stored (the head's name is styled by the document builder). */
  org: VtoStatementSnapshot['org'];
  tckName: string;
  settings: VtoSettingsView;
  /** Every vehicle of the legal entity, also the ones taken off the books. */
  vehicles: VtoVehicleView[];
  /** The cards of the employees of the legal entity as they read on the date (as the lists read them). */
  cards: Employee[];
}

/** What the warnings of the preview look at besides the statement itself. */
export interface VtoWarningContext {
  vehicles: VtoVehicleView[];
  cards: Employee[];
  /** The employees marked as drivers in the cards now. */
  liveDriverIds: string[];
}

/** A driver (operator, machinist) working today — to pick from when assigning a vehicle (the «Водій» mark in the card). */
export interface VtoDriverView {
  id: string;
  fullName: string;
  /** The rank title as the lists print it; empty for a conscript. */
  rank: string;
  vos: string;
  /** Liable for military service today (duty category LIABLE). */
  liable: boolean;
  /** The vehicles on the books assigned to him. */
  vehicleIds: string[];
}

/**
 * p. 15 of the Regulation: the enterprise notifies the TCK within 7 days of a vehicle leaving it (sold, written off,
 * handed over) — the letter VTO_DISPOSAL_NOTICE.
 */
export type VtoDisposalBasis = 'SOLD' | 'WRITTEN_OFF' | 'TRANSFERRED';

/** A vehicle taken off the books as the notice prints it (frozen into the letter). */
export interface VtoDisposedVehicle {
  vehicleId: string;
  type: string;
  brand: string;
  plateNumber: string;
  manufactureYear: number | null;
  disposedAt: IsoDate;
  basis: VtoDisposalBasis | null;
  /** The new owner (name, code); may name a person — the snapshot is encrypted at rest. */
  disposedTo: string;
}

/** Everything the notice prints, frozen into the letter when it is formed (letter.params.vtoDisposal, encrypted). */
export interface VtoDisposalSnapshot {
  tckName: string;
  org: VtoStatementSnapshot['org'];
  vehicles: VtoDisposedVehicle[];
}

/** Which disposal a notice reports (letter.params.vtoDisposalRefs, plain — ids and dates only). */
export interface VtoDisposalRef {
  vehicleId: string;
  disposedAt: IsoDate;
}

/** A «Повідомлення про відчуження» letter as the vehicles table links to it. */
export interface VtoDisposalNoticeRef {
  id: string;
  number: string;
  date: IsoDate;
  status: LetterStatus;
}

/** A disposal not yet reported to the TCK by a sent notice (the inbox and the daily reminder). */
export interface VtoPendingDisposal {
  vehicleId: string;
  legalEntityId: string;
  /** «Renault Master AA1234BB» — the vehicle, no personal data. */
  label: string;
  disposedAt: IsoDate;
  /** The last day of the 7-day term. */
  dueDate: IsoDate;
  overdue: boolean;
}
