import type { LetterSignatureCheck } from '../../letters/entities/letter-signature-check.entity.js';
import type { KepInspection } from '../../shared/interfaces/kep.interface.js';
import type { LetterSignatureCheckView } from '../../shared/interfaces/signature.interface.js';
import { LETTER_KEP_NOTES } from '../signatures.constants.js';

/** A full KEP check → the row that keeps it (who ran it — `checkedById`). */
export function checkRow(
  inspection: KepInspection,
  ids: { letterId: string; signatureId: string; checkedById: string | null },
): Partial<LetterSignatureCheck> {
  return {
    ...ids,
    status: inspection.status,
    level: inspection.level,
    reason: inspection.reason,
    signerName: inspection.signer?.fullName ?? '',
    provider: inspection.signer?.issuer ?? '',
    certificateSerial: inspection.signer?.serial ?? '',
    chainOk: inspection.chainOk,
    ocspStatus: inspection.ocsp?.status ?? null,
    ocspAt: inspection.ocsp?.at ?? null,
    checkedAt: inspection.checkedAt,
  };
}

/** The kept check → what the API shows (the reason as a text for the user). */
export function checkView(row: LetterSignatureCheck): LetterSignatureCheckView {
  return {
    status: row.status,
    level: row.level,
    reason: row.reason,
    note: row.reason ? LETTER_KEP_NOTES[row.reason] : null,
    signerName: row.signerName,
    provider: row.provider,
    certificateSerial: row.certificateSerial,
    chainOk: row.chainOk,
    ocspStatus: row.ocspStatus,
    ocspAt: row.ocspAt,
    checkedAt: row.checkedAt,
  };
}
