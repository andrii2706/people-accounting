import type { NotificationStatus } from './organization.interface';
import type { EntityQuota } from './report.interface';

/** A legal entity of the client in the list: requisites, the head and the responsible person. */
/**
 * GET /legal-entities/mine — the general requisites of the own legal entity, read-only (the accountant's «Юридична
 * особа»): no people but its head, no counts, no quota, no settings.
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
  /** Pays for the access in this module (otherwise — a separate agreement or the portal). */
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
  /** All employees including the dismissed — while there are any, the entity cannot be deleted. */
  allEmployees: number;
  /** Reservation quota today: percent, base, places, reserved by the entity. */
  quota: EntityQuota;
}

/** The legal entity form (GET /api/legal-entities/:id and the body of POST / PATCH). */
export interface LegalEntityForm {
  fullName: string;
  nameLocative: string;
  shortName: string;
  edrpou: string;
  address: string;
  postalCode: string;
  phone: string;
  email: string;
  letterNumberPrefix: string;
  headPosition: string;
  headName: string;
  responsibleName: string;
  responsiblePosition: string;
  responsiblePhone: string;
  /** Reservation quota in percent as typed ('' — not set). */
  reservationQuotaPercent: string;
  /** The criticality document: name, issuing authority, date, number; the criticality lasts until (inclusive). */
  reservationQuotaDocName: string;
  reservationQuotaAuthority: string;
  reservationQuotaDocDate: string;
  reservationQuotaDocNumber: string;
  reservationQuotaValidUntil: string;
  /** Extra e-mail addresses for reminders about its employees, comma-separated. */
  notifyEmails: string;
}

/** Request body of POST / PATCH: no user — null. */
export interface LegalEntityBody extends Omit<
  LegalEntityForm,
  'reservationQuotaPercent' | 'reservationQuotaDocDate' | 'reservationQuotaValidUntil'
> {
  reservationQuotaPercent: number | null;
  reservationQuotaDocDate: string | null;
  reservationQuotaValidUntil: string | null;
}

export interface LegalEntity extends LegalEntityBody {
  id: string;
  headUserId: string | null;
  responsibleUserId: string | null;
}

/** Company data found in the free ЄДР service — to fill the form. */
export interface RegistryCompany {
  edrpou: string;
  fullName: string;
  shortName: string;
  address: string;
  postalCode: string;
  headName: string;
  headFullName: string;
  terminated: boolean;
  kved: string;
  source: string;
}

/** Route data of the legal entity form: the entity (null — a new one), the users, the e-mail status. */
export interface LegalEntityPageData {
  entity: LegalEntity | null;
  /** System accounts of the head and of the responsible person (none for a new entity). */
  people: EntityPeople;
  status: NotificationStatus;
  /** Quota today (none for a new entity): the base for the live calculation in the form. */
  quota: EntityQuota | null;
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
  lastLoginAt: string | null;
  mustChangePassword: boolean;
}

export type EntityPeople = Record<EntityPerson, PersonAccess | null>;

/** POST …/people/:person/access — a new account gets a temporary password (shown once). */
export interface GrantAccessResult {
  access: PersonAccess;
  temporaryPassword: string | null;
  /** The temporary password was e-mailed to the person. */
  mailSent: boolean;
  expiresAt: string | null;
}

/** DELETE …/people/:person/access */
export interface RevokeAccessResult {
  /** false — the account is linked to another legal entity and stays on. */
  deactivated: boolean;
  email: string;
}

export interface GrantAccessRequest {
  email: string;
  role: AccessRole;
}

/** PUT …/people/:person — a new head / responsible person. */
export interface ChangePersonRequest {
  fullName: string;
  position: string;
  phone?: string;
  revokePrevious: boolean;
  email?: string;
  role?: AccessRole;
}

export interface ChangePersonResult {
  revoked: RevokeAccessResult | null;
  granted: GrantAccessResult | null;
}

/** The «replace the person» form. */
export interface ChangePersonForm {
  fullName: string;
  position: string;
  phone: string;
  revokePrevious: boolean;
  email: string;
  role: AccessRole;
}

/** One recalculation of the reservation quota. */
export interface QuotaRecalculation {
  id: string;
  createdAt: string;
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

/** GET /api/legal-entities/:id/quota */
export interface QuotaPage {
  quota: EntityQuota;
  docName: string;
  docDate: string | null;
  docNumber: string;
  recalculations: QuotaRecalculation[];
  notify: QuotaNotifySettings;
  recipients: number;
  extraEmails: string[];
  mailConfigured: boolean;
}

/** The quota page with the legal entity it belongs to. */
export interface QuotaPageData extends QuotaPage {
  entityId: string;
  entityName: string;
}
