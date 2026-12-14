/**
 * The statement frozen into its letter: encrypted at rest with the keys of the employee cards (it holds the names,
 * the addresses and the phones of people), next to a summary without personal data for the lists and the UI.
 */
import { decryptField, encryptField } from '../../common/crypto/field-encryption.js';
import type { LetterParams } from '../../shared/interfaces/letter.interface.js';
import type { VtoStatementSnapshot, VtoStatementSummary } from '../../shared/interfaces/vto.interface.js';

/** The counts of a statement — what the register of letters may show. */
export function vtoSummary(s: VtoStatementSnapshot): VtoStatementSummary {
  return {
    reportDate: s.reportDate,
    vehicles: s.vehicles.length,
    driversTotal: s.driversTotal,
    driversLiable: s.driversLiable,
    tckName: s.tckName,
  };
}

/** The params of a letter keeping the statement: the snapshot encrypted, the summary in plain. */
export function sealVtoSnapshot(s: VtoStatementSnapshot): Required<Pick<LetterParams, 'vto' | 'vtoSummary'>> {
  return { vto: encryptField(JSON.stringify(s)) as string, vtoSummary: vtoSummary(s) };
}

/**
 * The statement of a letter, decrypted; null when the letter has none. A plain object — a letter formed before the
 * snapshot was encrypted — is read as it is.
 */
export function readVtoSnapshot(
  params: Record<string, unknown> | LetterParams | null | undefined,
): VtoStatementSnapshot | null {
  const stored = (params as LetterParams | null | undefined)?.vto;
  if (!stored) return null;
  if (typeof stored === 'object') return stored;
  const plain = decryptField(stored);
  return plain ? (JSON.parse(plain) as VtoStatementSnapshot) : null;
}

/**
 * The params as the letter API shows them: the statement itself never leaves the server, its summary does; nor does
 * the snapshot of a notice about the disposal (the ids and the dates it reports do).
 */
export function publicLetterParams<T extends Record<string, unknown>>(params: T | null | undefined): T {
  if (!params || !('vto' in params || 'vtoDisposal' in params)) return (params ?? {}) as T;
  const { vto: _vto, vtoDisposal: _disposal, ...rest } = params;
  // a letter formed before the summary existed still shows its counts
  const legacy =
    !rest['vtoSummary'] && typeof _vto === 'object' && _vto ? vtoSummary(_vto as VtoStatementSnapshot) : null;
  return (legacy ? { ...rest, vtoSummary: legacy } : rest) as unknown as T;
}
