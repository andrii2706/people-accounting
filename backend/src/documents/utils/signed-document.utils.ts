import { PDF_MIME, TEXT_MIME } from '../../common/constants/mime.constants.js';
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
  return key
    .replace(/\.p7s$/i, '')
    .toLowerCase()
    .endsWith('.pdf')
    ? { ext: '.pdf', mime: PDF_MIME }
    : { ext: '.txt', mime: TEXT_MIME };
}
