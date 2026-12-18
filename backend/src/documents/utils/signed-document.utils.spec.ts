import { describe, expect, it, vi } from 'vitest';
import { documentFileType, signedBytes } from './signed-document.utils.js';

describe('signedBytes', () => {
  it('a row with a stored PDF: the stored bytes, never the text column', async () => {
    const pdf = Buffer.from('%PDF-1.3 \xe2\x80\x9c bytes', 'latin1');
    const storage = { get: vi.fn().mockResolvedValue(pdf) };
    const bytes = await signedBytes({ documentKey: 'offers/e/x.pdf', document: 'text that must not be used' }, storage);
    expect(storage.get).toHaveBeenCalledWith('offers/e/x.pdf');
    expect(bytes.equals(pdf)).toBe(true);
  });

  it('a legacy text row: the UTF-8 bytes of the text, the storage is not asked', async () => {
    const storage = { get: vi.fn() };
    const bytes = await signedBytes({ documentKey: null, document: 'ЗАЯВА\n' }, storage);
    expect(storage.get).not.toHaveBeenCalled();
    expect(bytes.equals(Buffer.from('ЗАЯВА\n', 'utf8'))).toBe(true);
  });
});

describe('documentFileType', () => {
  it.each([
    ['offers/e/x.pdf.p7s', '.pdf', 'application/pdf'],
    ['offers/e/x.pdf', '.pdf', 'application/pdf'],
    ['signups/x/statement.txt.p7s', '.txt', 'text/plain; charset=utf-8'],
    ['signups/x/statement.txt', '.txt', 'text/plain; charset=utf-8'],
  ])('%s → %s', (key, ext, mime) => {
    expect(documentFileType(key)).toEqual({ ext, mime });
  });
});
