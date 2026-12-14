/** The settings of the statement: what the page shows (with the defaults) and what a save keeps (a merge). */
import type {
  VtoContact,
  VtoContainerCounts,
  VtoContainers,
  VtoRepairRow,
  VtoSettingsView,
} from '../../shared/interfaces/vto.interface.js';
import type { VtoSettings } from '../entities/vto-settings.entity.js';
import type { VtoContactDto, VtoContainerCountsDto, VtoRepairRowDto, VtoSettingsDto } from '../vto.dto.js';
import { VTO_CONTACT_POSITIONS, VTO_CONTACT_ROLES, VTO_CONTAINER_KEYS, VTO_REPAIR_COUNTS } from '../vto.constants.js';

/** What the settings fall back to while nothing is chosen: the head of the legal entity and its main TCK. */
export interface VtoSettingsDefaults {
  tckId: string | null;
  headPosition: string;
  headName: string;
  phone: string;
}

const counts = (src?: Partial<VtoContainerCounts> | VtoContainerCountsDto | null): VtoContainerCounts =>
  Object.fromEntries(VTO_CONTAINER_KEYS.map((k) => [k, Number(src?.[k] ?? 0) || 0])) as unknown as VtoContainerCounts;

export const emptyContainers = (): VtoContainers => ({ available: counts(), assigned: counts() });

const contactOf = (c: VtoContactDto | VtoContact): VtoContact => ({
  role: c.role,
  position: (c.position ?? '').trim(),
  fullName: (c.fullName ?? '').trim(),
  officePhone: (c.officePhone ?? '').trim(),
  address: (c.address ?? '').trim(),
  mobilePhone: (c.mobilePhone ?? '').trim(),
});

/** Section 4 in the order of the form: the director, the deputy (chief engineer), HR. */
export const sortContacts = (list: VtoContact[]): VtoContact[] =>
  [...list].sort((a, b) => VTO_CONTACT_ROLES.indexOf(a.role) - VTO_CONTACT_ROLES.indexOf(b.role));

const repairOf = (r: VtoRepairRowDto | VtoRepairRow): VtoRepairRow => ({
  specialization: (r.specialization ?? '').trim(),
  vehiclesCapital: r.vehiclesCapital ?? 0,
  vehiclesMedium: r.vehiclesMedium ?? 0,
  engines: r.engines ?? 0,
  units: r.units ?? 0,
  tires: r.tires ?? 0,
  repairPlaces: r.repairPlaces ?? 0,
});

/** The contact of the director made of the requisites of the legal entity. */
export function headContact(d: VtoSettingsDefaults): VtoContact {
  return {
    role: 'HEAD',
    position: d.headPosition || VTO_CONTACT_POSITIONS.HEAD,
    fullName: d.headName,
    officePhone: d.phone,
    address: '',
    mobilePhone: '',
  };
}

/**
 * The settings as the page shows them. Defaults are filled only here, at read time, and never stored: no TCK chosen —
 * the main one of the legal entity; no director among the heads — the one of its requisites. `defaults` tells the page
 * which of the two were filled in.
 */
export function vtoSettingsView(
  legalEntityId: string,
  row: VtoSettings | null,
  defaults: VtoSettingsDefaults,
): VtoSettingsView {
  const contacts = (row?.contacts ?? []).map(contactOf);
  const tckDefaulted = !row?.tckId && !!defaults.tckId;
  const headDefaulted = !contacts.some((c) => c.role === 'HEAD');
  return {
    legalEntityId,
    tckId: row?.tckId || defaults.tckId,
    ownershipForm: row?.ownershipForm ?? '',
    garageLocation: row?.garageLocation ?? '',
    contacts: sortContacts(headDefaulted ? [headContact(defaults), ...contacts] : contacts),
    alertPhone: row?.alertPhone ?? '',
    containers: {
      available: counts(row?.containers?.available),
      assigned: counts(row?.containers?.assigned),
    },
    repairs: (row?.repairs ?? []).map(repairOf),
    defaults: { tck: tckDefaulted, headContact: headDefaulted },
  };
}

/** The columns of the settings, empty — what a legal entity without a saved row starts from. */
type VtoSettingsColumns = Omit<
  VtoSettings,
  'legalEntityId' | 'legalEntity' | 'tck' | 'containers' | 'createdAt' | 'updatedAt'
> & { containers: VtoContainers };

/**
 * The columns a save writes: a merge — every key sent replaces the stored value (normalized), a key not sent keeps
 * it (or stays empty when nothing is stored yet). So «Тара та ремонт» never touches the requisites and the other way
 * round, and a default shown on the page is not frozen by a save of the other page.
 */
export function vtoSettingsRow(dto: VtoSettingsDto, stored: VtoSettings | null = null): VtoSettingsColumns {
  // a key sent as null counts as sent empty
  const text = (sent: string | null | undefined, kept: string | undefined) =>
    sent !== undefined ? (sent ?? '').trim() : (kept ?? '');
  const containers = dto.containers !== undefined ? dto.containers : stored?.containers;
  return {
    tckId: dto.tckId !== undefined ? dto.tckId || null : (stored?.tckId ?? null),
    ownershipForm: text(dto.ownershipForm, stored?.ownershipForm),
    garageLocation: text(dto.garageLocation, stored?.garageLocation),
    contacts: sortContacts(((dto.contacts !== undefined ? dto.contacts : stored?.contacts) ?? []).map(contactOf)),
    alertPhone: text(dto.alertPhone, stored?.alertPhone),
    containers: { available: counts(containers?.available), assigned: counts(containers?.assigned) },
    repairs: ((dto.repairs !== undefined ? dto.repairs : stored?.repairs) ?? [])
      .map(repairOf)
      // an empty row of the table is not kept
      .filter((r) => r.specialization || VTO_REPAIR_COUNTS.some((k) => r[k] > 0)),
  };
}
