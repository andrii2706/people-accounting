import type { IsoDate } from './common.interface.js';

/** Company data found in the Unified State Register by its code — to fill the legal entity form. */
export interface RegistryCompany {
  edrpou: string;
  fullName: string;
  shortName: string;
  address: string;
  postalCode: string;
  /** As in the signature: «Іван ПЕТРЕНКО». */
  headName: string;
  /** As in the register: «ПЕТРЕНКО ІВАН ІВАНОВИЧ» — to compare with a KEP certificate. */
  headFullName: string;
  /** The register states the company is terminated / being liquidated. */
  terminated: boolean;
  /** Main activity (КВЕД) — for reference. */
  kved: string;
  /** Where the data came from — shown under the form. */
  source: string;
}

/** A legal entity in the list: requisites, head, responsible person and how many employees it has. */
/**
 * GET /legal-entities/mine — the general requisites of the own legal entity, read-only: what the accountant needs to
 * pay and to check an invoice. No people but its head (position + name), no counts, no quota, no settings.
 */
export interface LegalEntityInfo {
  id: string;
  fullName: string;
  shortName: string;
  edrpou: string;
  address: string;
  postalCode: string;
  phone: string;
  email: string;
  headPosition: string;
  headName: string;
  /** The legal entity pays for the access in this module (otherwise — by a separate agreement or in the portal). */
  billingRequired: boolean;
}

export interface LegalEntitySummary {
  id: string;
  fullName: string;
  shortName: string;
  edrpou: string;
  headPosition: string;
  headName: string;
  responsibleName: string;
  responsiblePosition: string;
  headUserId: string | null;
  responsibleUserId: string | null;
  /** Working employees today (the dismissed are not counted). */
  employees: number;
  /** All employees including the dismissed — the entity cannot be deleted while it has any. */
  allEmployees: number;
  /** Reservation quota today: percent, base, places, how many the entity has reserved. */
  quota: EntityQuota;
}

/** Quota use of one legal entity on a date (dashboard). */
export interface EntityQuota {
  id: string;
  name: string;
  /** Quota in percent (null — not set). */
  percent: number | null;
  /** Working military-liable men (without those reserved by another enterprise). */
  base: number;
  /** Of the base: mobilized from 18.05.2024 (those mobilized earlier are not in the base). */
  mobilizedInBase: number;
  /** Working part-timers with a deferral marked «не враховується у квоту» — left out of the base. */
  partTimeExcluded: number;
  /** Places = percent × base, rounded down (null — no quota). */
  quota: number | null;
  reservedCompany: number;
  available: number | null;
  exceeded: boolean;
  /** The criticality lasts until (inclusive); null — not stated. */
  validUntil: IsoDate | null;
  /** The criticality is over: no free places under the quota. */
  expired: boolean;
}

/** Raw answer of the ЄДР lookup service (field names as documented by the provider). */
export interface RegistryRawCompany {
  egrpou?: string | number;
  name?: string;
  name_short?: string;
  address?: string;
  director?: string;
  kved?: string;
  kved_number?: string;
  /** «зареєстровано» / «припинено» … — the providers name it differently. */
  status?: string;
  state?: string;
  stan?: string;
}

/** Postgres row count by legal entity. */
export interface EntityCountRow {
  legalEntityId: string;
  count: string;
}

/** The TCK where most employees of a legal entity are registered (raw query row). */
export interface TckUsageRow {
  tckId: string;
}

/** Who in the legal entity: the head or the person responsible for military registration. */
export type EntityPerson = 'HEAD' | 'RESPONSIBLE';

/** Roles a head / responsible person can get. */
export type AccessRole = 'HR' | 'DIRECTOR' | 'ENTITY_ADMIN';

/** The system account linked to the head / the responsible person. */
export interface PersonAccess {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  mustChangePassword: boolean;
}

/** Result of giving access: a new account gets a temporary password (shown once). */
export interface GrantAccessResult {
  access: PersonAccess;
  /** null — an existing account was linked, its password did not change. */
  temporaryPassword: string | null;
  /** The temporary password was e-mailed to the person (the access mailbox is set). */
  mailSent: boolean;
  expiresAt: Date | null;
}

/** Result of turning access off. */
export interface RevokeAccessResult {
  /** false — the account is still linked to another legal entity, so it stays active. */
  deactivated: boolean;
  email: string;
}

/** How one employee counts for the quota of his legal entity on a date. */
export interface QuotaStanding {
  legalEntityId: string | null;
  employed: boolean;
  /** Counted in the base of the quota (a working military-liable man). */
  inBase: boolean;
  /** …of them mobilized from 18.05.2024 (still counted). */
  mobilizedInBase: boolean;
  /** A working part-timer marked «не враховується у квоту бронювання». */
  partTimeExcluded: boolean;
  /** Reserved by his own enterprise (uses a place). */
  reservedOwn: boolean;
}

/** One recalculation of the quota, as the quota page lists it. */
export interface QuotaRecalculationView {
  id: string;
  createdAt: Date;
  reason: string;
  base: number;
  prevBase: number | null;
  quota: number | null;
  prevQuota: number | null;
  reservedCompany: number;
  prevReserved: number | null;
  available: number | null;
  exceeded: boolean;
}

/** Which quota e-mails the legal entity gets. */
export interface QuotaNotifySettings {
  exceeded: boolean;
  decreased: boolean;
  expiring: boolean;
}

/** The quota page of a legal entity: the numbers now, the recalculations, the e-mails. */
export interface QuotaPage {
  quota: EntityQuota;
  docName: string;
  docDate: IsoDate | null;
  docNumber: string;
  recalculations: QuotaRecalculationView[];
  notify: QuotaNotifySettings;
  /** Where the e-mails go: the users of the legal entity with reminders on + its extra addresses. */
  recipients: number;
  extraEmails: string[];
  mailConfigured: boolean;
}

/** What the quota e-mail says (numbers only — no names of employees). */
export interface QuotaLetterInput {
  kind: 'EXCEEDED' | 'DECREASED' | 'EXPIRING';
  entityName: string;
  entityCode: string;
  reason: string;
  percent: number | null;
  base: number;
  prevBase: number | null;
  quota: number | null;
  reservedCompany: number;
  available: number | null;
  prevAvailable: number | null;
  validUntil: IsoDate | null;
  url: string;
}
