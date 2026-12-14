import type { Option } from './common.interface';

export type MaritalStatus = 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'OTHER';

export type FamilyRelation = 'HUSBAND' | 'WIFE' | 'SON' | 'DAUGHTER';

export type ListGroup = 'G1' | 'G1R' | 'G2' | 'G2R' | 'G3' | 'G3R' | 'G4' | 'G4R';

export type DutyCategory = 'LIABLE' | 'RESERVIST' | 'CONSCRIPT';

/** The four personal registration lists (reservists go with their composition). */
export type ListSection = 'OFFICERS' | 'SOLDIERS' | 'WOMEN' | 'CONSCRIPTS';

export type ChangeType =
  | 'LAST_NAME'
  | 'FIRST_NAME'
  | 'MIDDLE_NAME'
  | 'POSITION'
  | 'REGISTERED_ADDRESS'
  | 'ACTUAL_ADDRESS'
  | 'PASSPORT'
  | 'FOREIGN_PASSPORT'
  | 'EDUCATION'
  | 'MARITAL_STATUS'
  | 'REGISTRY_NUMBER'
  | 'RANK'
  | 'VOS'
  | 'MILITARY_DOC'
  | 'TCK'
  | 'FITNESS'
  | 'MILITARY_SERVICE'
  | 'DEFERRAL'
  | 'RESERVATION'
  | 'RESERVE_SERVICE'
  | 'MOBILIZATION_ORDER'
  | 'DATA'
  | 'HIRE'
  | 'DISMISSAL';

export interface Tck {
  id: string;
  name: string;
  nameGenitive: string;
  address: string;
  postalCode: string;
  phone: string;
  email: string;
  /** «Львівська область», «м. Київ» */
  region: string;
  /** «Шевченківський район»; '' — a regional or city centre */
  district: string;
  /** «м. Броди», «смт Петриківка» */
  city: string;
  isActive: boolean;
}

/** The filters of the TCK directory (NO_TCK_DISTRICT — the regional and city centres). */
export interface TckFilter {
  query: string;
  region: string;
  city: string;
  district: string;
}

export type CompositionKey =
  | 'CONSCRIPT'
  | 'PRIVATE'
  | 'JUNIOR_NCO'
  | 'SENIOR_NCO'
  | 'HIGHER_NCO'
  | 'JUNIOR_OFFICER'
  | 'SENIOR_OFFICER'
  | 'HIGHER_OFFICER';

export interface Rank {
  /** 0…22 — the current ranks (0 — conscript); negative — the old titles and «Інше звання». */
  code: number;
  army: string;
  navy: string;
  ageLimit: number;
  composition: CompositionKey;
  /** '' for «Інше звання» (its composition is chosen in the card). */
  compositionLabel: string;
  /** A title from before the reforms of 2016 / 2020 (рядовий, прапорщик…): the rules follow `equivalent`. */
  legacy?: boolean;
  /** The current rank (its code) an old title corresponds to. */
  equivalent?: number;
  /** «Інше звання»: the title and the composition are typed in the card. */
  custom?: boolean;
}

export interface Dictionaries {
  ranks: Rank[];
  educationLevels: string[];
  maritalStatuses: { value: MaritalStatus; labelM: string; labelF: string }[];
  militaryDocumentTypes: string[];
  fitnessStatuses: string[];
  familyRelations: Option<FamilyRelation>[];
  changeTypes: Option<ChangeType>[];
  listGroups: Option<ListGroup>[];
  listSections: Option<ListSection>[];
  dutyCategories: Option<DutyCategory>[];
  /** The compositions «Інше звання» can be chosen with (older servers — missing). */
  rankCompositions?: Option<CompositionKey>[];
}

export type TckLevel = 'O' | 'R' | 'M';

export interface ParsedTckName {
  /** Stem of the distinguishing adjective: «шевченківськ», «личаківськ», «київськ». */
  adj: string | null;
  level: TckLevel | null;
  /** Number of the «відділ» (department) or null for the TCK itself. */
  dept: number | null;
  /** Stem of the city: «льво», «киов». */
  city: string | null;
}
