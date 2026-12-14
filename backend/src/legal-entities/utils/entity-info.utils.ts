import type { LegalEntityInfo } from '../../shared/interfaces/legal-entity.interface.js';
import type { LegalEntity } from '../legal-entity.entity.js';

/**
 * Only the general requisites of a legal entity (the page «Юридична особа» of the accountant): never the responsible
 * person, the accounts, the quota, the reminder addresses or the settings — a field added to the entity stays out
 * until it is added here.
 */
export function toLegalEntityInfo(e: LegalEntity): LegalEntityInfo {
  return {
    id: e.id,
    fullName: e.fullName,
    shortName: e.shortName ?? '',
    edrpou: e.edrpou,
    address: e.address ?? '',
    postalCode: e.postalCode ?? '',
    phone: e.phone ?? '',
    email: e.email ?? '',
    headPosition: e.headPosition ?? '',
    headName: e.headName ?? '',
    billingRequired: !!e.billingRequired,
  };
}
