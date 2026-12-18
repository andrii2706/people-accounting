import { P7S_MIME, PDF_MIME, TEXT_MIME } from '../../common/constants/mime.constants.js';
import { sha256 } from '../../common/utils/hash.utils.js';
import type { StorageService } from '../../storage/storage.service.js';

/**
 * The exact bytes that were offered for signing: the stored PDF (`documentKey`), or — for a row formed before the
 * documents became PDF — the UTF-8 bytes of its text. Never a re-rendered document.
 */
export async function signedBytes(
  row: { documentKey: string | null; document: string },
  storage: Pick<StorageService, 'get'>,
): Promise<Buffer> {
  return row.documentKey ? storage.get(row.documentKey) : Buffer.from(row.document, 'utf8');
}

/** The extension and MIME of a stored document from its key (a `.p7s` next to it names the same document). */
export function documentFileType(key: string): { ext: '.pdf' | '.txt'; mime: string } {
  return signedDocumentKey(key).toLowerCase().endsWith('.pdf')
    ? { ext: '.pdf', mime: PDF_MIME }
    : { ext: '.txt', mime: TEXT_MIME };
}

/** `<document>.p7s`, or `<document>.<hash>.p7s` (a signature kept after a failed save) → `<document>`. */
export function signedDocumentKey(signatureKey: string): string {
  return signatureKey.replace(/(?:\.[0-9a-f]{12})?\.p7s$/i, '');
}

/**
 * Writes a file of a write-once storage; the same bytes already there (a retry after a failed save) are fine.
 * Other bytes under that key — the error of the storage.
 */
export async function putOnce(
  storage: Pick<StorageService, 'put' | 'get'>,
  key: string,
  data: Buffer,
  mime: string,
): Promise<void> {
  try {
    await storage.put(key, data, mime);
  } catch (err) {
    const stored = await storage.get(key).catch(() => null);
    if (!stored?.equals(data)) throw err;
  }
}

/**
 * Keeps the detached signature of a stored document: `<document>.p7s`. When a signing failed after its .p7s was
 * written (a database error) the key is taken for good — the same signature again reuses it, another one goes to
 * `<document>.<hash>.p7s`, so the document stays signable. Returns the key to record.
 */
export async function keepSignature(
  storage: Pick<StorageService, 'put' | 'get'>,
  documentKey: string,
  der: Buffer,
): Promise<string> {
  const key = `${documentKey}.p7s`;
  try {
    await storage.put(key, der, P7S_MIME);
    return key;
  } catch (err) {
    const stored = await storage.get(key).catch(() => null);
    if (!stored) throw err;
    if (stored.equals(der)) return key;
  }
  const retry = `${documentKey}.${sha256(der).slice(0, 12)}.p7s`;
  await putOnce(storage, retry, der, P7S_MIME);
  return retry;
}
