import type { LetterStatus } from './letter.interface';

/**
 * «Транспорт (ВТО)»: mirror of the API types (backend shared/interfaces/vto.interface.ts). Dates are ISO
 * «YYYY-MM-DD» strings.
 */

/** One row of section 4: the heads to be notified (director, deputy / chief engineer, head of HR). */
export type VtoContactRole = 'HEAD' | 'DEPUTY' | 'HR';

export interface VtoContact {
  role: VtoContactRole;
  position: string;
  fullName: string;
  officePhone: string;
  /** Place of residence or registration. */
  address: string;
  mobilePhone: string;
}

/** Section 6: metal containers and refuelling equipment. */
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
  repairPlaces: number;
}

/** The settings of the statement of one legal entity. */
export interface VtoSettingsView {
  legalEntityId: string;
  tckId: string | null;
  ownershipForm: string;
  garageLocation: string;
  contacts: VtoContact[];
  alertPhone: string;
  containers: VtoContainers;
  repairs: VtoRepairRow[];
  /** Which values are filled in by the server at read time (nothing chosen yet), not stored. */
  defaults: VtoSettingsDefaults;
}

/** The defaults of the settings — the requisites page marks them «підставлено автоматично». */
export interface VtoSettingsDefaults {
  /** No TCK chosen: the main TCK of the legal entity is shown. */
  tck: boolean;
  /** No director among the heads: the one of the requisites of the legal entity is shown. */
  headContact: boolean;
}

/** PUT settings of «Реквізити відомості» — only its keys (the server merges: the rest is kept). */
export type VtoRequisitesInput = Pick<
  VtoSettingsView,
  'tckId' | 'ownershipForm' | 'garageLocation' | 'contacts' | 'alertPhone'
>;

/** PUT settings of «Тара та ремонт» — only its keys (the server merges: the rest is kept). */
export type VtoEquipmentInput = Pick<VtoSettingsView, 'containers' | 'repairs'>;

/** PUT settings: a merge — the keys sent replace the stored values, the others are kept. */
export type VtoSettingsInput = VtoRequisitesInput | VtoEquipmentInput;

/** A vehicle or a piece of machinery, including trailers (section 5). */
export interface VtoVehicleView {
  id: string;
  legalEntityId: string;
  type: string;
  brand: string;
  plateNumber: string;
  technicalCondition: string;
  manufactureYear: number | null;
  /** Residual (balance) value, thousand UAH. */
  residualValue: number | null;
  acquiredAt: string | null;
  /** From this date it is not in the statement. */
  disposedAt: string | null;
  /** How it left the enterprise (for the notice to the TCK); null — not said. */
  disposalBasis: VtoDisposalBasis | null;
  /** To whom: the name and the code of the new owner. */
  disposedTo: string;
  /** The notice to the TCK about the disposal: the sent one, otherwise the latest draft; null — none formed. */
  disposalNotice: VtoDisposalNoticeRef | null;
  /** The last day of the 7-day term while no sent notice covers the disposal; null otherwise. */
  disposalNoticeDue: string | null;
  driverEmployeeId: string | null;
  driverName: string;
  notes: string;
}

/** POST / PATCH vehicle body (PATCH — only the fields that change). */
export interface VtoVehicleInput {
  type: string;
  brand: string;
  plateNumber?: string;
  technicalCondition?: string;
  manufactureYear?: number | null;
  residualValue?: number | null;
  acquiredAt?: string | null;
  disposedAt?: string | null;
  disposalBasis?: VtoDisposalBasis | null;
  disposedTo?: string;
  driverEmployeeId?: string | null;
  notes?: string;
}

export interface VtoStatementPerson {
  fullName: string;
  birthYear: string;
  vos: string;
  rank: string;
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

/** Everything the statement prints. */
export interface VtoStatementSnapshot {
  reportDate: string;
  tckName: string;
  org: {
    fullName: string;
    shortName: string;
    edrpou: string;
    address: string;
    postalCode: string;
    headPosition: string;
    headName: string;
  };
  ownershipForm: string;
  garageLocation: string;
  contacts: VtoContact[];
  alertPhone: string;
  vehicles: VtoStatementVehicle[];
  containers: VtoContainers;
  repairs: VtoRepairRow[];
  driversTotal: number;
  driversLiable: number;
}

/** What the letter shows of its statement (no personal data: letter.params.vtoSummary). */
export interface VtoStatementSummary {
  reportDate: string;
  vehicles: number;
  driversTotal: number;
  driversLiable: number;
  tckName: string;
}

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

/** «Переглянути» before forming: what the statement on the date would hold. */
export interface VtoPreview {
  snapshot: VtoStatementSnapshot;
  warnings: VtoWarning[];
}

export interface VtoPeriod {
  from: string;
  to: string;
  /** 20 June / 20 December. */
  deadline: string;
  /** The deadline, or the last working day before it when the 20th is a weekend. */
  submitBy: string;
}

export interface VtoLetterRef {
  id: string;
  number: string;
  date: string;
  status: LetterStatus;
  reportDate: string | null;
}

/** The banner: the nearest deadline and whether the statement of its half-year was sent. */
export interface VtoDeadlineView extends VtoPeriod {
  daysLeft: number;
  sent: boolean;
  lastLetter: VtoLetterRef | null;
}

/** A driver to pick from when assigning a vehicle. */
export interface VtoDriverView {
  id: string;
  fullName: string;
  rank: string;
  vos: string;
  liable: boolean;
  vehicleIds: string[];
}

/** POST api/letters/vto */
export interface VtoLetterRequest {
  legalEntityId: string;
  reportDate: string;
  date?: string;
  number?: string;
}

/** The vehicle dialog's form: every field as typed (numbers as text, so «412,5» can be entered). */
export interface VtoVehicleForm {
  type: string;
  brand: string;
  plateNumber: string;
  technicalCondition: string;
  manufactureYear: string;
  residualValue: string;
  acquiredAt: string;
  driverEmployeeId: string;
  notes: string;
}

/** A count of the equipment form as typed (empty — 0). */
export type VtoCountsForm = Record<keyof VtoContainerCounts, string>;

/** «Реквізити відомості» form: every field as typed. */
export interface VtoRequisitesForm {
  tckId: string;
  /** Point 2: the form of ownership («приватна», «державна»…; one of VTO_OWNERSHIP_FORMS). */
  ownership: string;
  /** Point 2: the branch («оптова торгівля»); saved together with the form as «приватна власність, оптова торгівля». */
  industry: string;
  garageLocation: string;
  alertPhone: string;
  contacts: VtoContact[];
}

/** One row of the repair table as typed. */
export interface VtoRepairForm {
  specialization: string;
  vehiclesCapital: string;
  vehiclesMedium: string;
  engines: string;
  units: string;
  tires: string;
  repairPlaces: string;
}

/** «Тара та ремонт» form: every number as typed. */
export interface VtoEquipmentForm {
  available: VtoCountsForm;
  assigned: VtoCountsForm;
  repairs: VtoRepairForm[];
}

/** What the «Відомість ВТО» page opens with (vtoReportResolver). */
export interface VtoReportData {
  /** Null while a main administrator has not chosen a legal entity: nothing is requested. */
  entityId: string | null;
  date: string;
  preview: VtoPreview | null;
  /** Why the server refused the preview (a date after today, no access…), in Ukrainian; empty otherwise. */
  previewError: string;
  deadline: VtoDeadlineView | null;
}

/** p. 15 of the Regulation: how a vehicle left the enterprise (the notice to the TCK within 7 days). */
export type VtoDisposalBasis = 'SOLD' | 'WRITTEN_OFF' | 'TRANSFERRED';

/** A «Повідомлення про відчуження» letter as the vehicles table links to it. */
export interface VtoDisposalNoticeRef {
  id: string;
  number: string;
  date: string;
  status: LetterStatus;
}

/** POST api/letters/vto-disposal. */
export interface VtoDisposalLetterRequest {
  legalEntityId?: string;
  vehicleIds: string[];
}
