import { describe, expect, it, vi } from 'vitest';
import type { StorageService } from '../../storage/storage.service.js';
import { documentFileType, keepSignature, putOnce, signedBytes, signedDocumentKey } from './signed-document.utils.js';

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

describe('keepSignature — the .p7s next to a document, write-once', () => {
  /** A write-once storage like the real one: a second put of a key fails. */
  function storage() {
    const files = new Map<string, Buffer>();
    const put = vi.fn(async (key: string, data: Buffer) => {
      if (files.has(key)) throw new Error('EEXIST');
      files.set(key, data);
    });
    const get = vi.fn(async (key: string) => {
      const data = files.get(key);
      if (!data) throw new Error('ENOENT');
      return data;
    });
    return Object.assign({ put, get } as unknown as Pick<StorageService, 'put' | 'get'>, { files, put, get });
  }
  const A = Buffer.from([0x30, 0x82, 0x01]);
  const B = Buffer.from([0x30, 0x82, 0x02]);

  it('the first signature goes to <document>.p7s', async () => {
    const s = storage();
    expect(await keepSignature(s, 'offers/le1/x.pdf', A)).toBe('offers/le1/x.pdf.p7s');
  });

  it('a retry with the same bytes after a failed save reuses the stored file', async () => {
    const s = storage();
    await keepSignature(s, 'offers/le1/x.pdf', A);
    expect(await keepSignature(s, 'offers/le1/x.pdf', A)).toBe('offers/le1/x.pdf.p7s');
  });

  it('another signature after a failed save goes next to it, and still names the same document', async () => {
    const s = storage();
    await keepSignature(s, 'offers/le1/x.pdf', A);
    const key = await keepSignature(s, 'offers/le1/x.pdf', B);
    expect(key).toMatch(/^offers\/le1\/x\.pdf\.[0-9a-f]{12}\.p7s$/);
    expect(s.files.get(key)!.equals(B)).toBe(true);
    expect(signedDocumentKey(key)).toBe('offers/le1/x.pdf');
    expect(documentFileType(key).ext).toBe('.pdf');
    expect(signedDocumentKey('signups/r/statement.txt.p7s')).toBe('signups/r/statement.txt');
  });

  it('a storage error that is not «already there» is not hidden', async () => {
    const s = storage();
    s.put.mockRejectedValueOnce(new Error('bucket down'));
    await expect(keepSignature(s, 'offers/le1/x.pdf', A)).rejects.toThrow('bucket down');
  });
});

describe('putOnce', () => {
  it('the same bytes again are fine; other bytes are refused', async () => {
    const files = new Map<string, Buffer>();
    const s = {
      put: async (key: string, data: Buffer) => {
        if (files.has(key)) throw new Error('EEXIST');
        files.set(key, data);
      },
      get: async (key: string) => files.get(key) ?? Promise.reject(new Error('ENOENT')),
    } as unknown as Pick<StorageService, 'put' | 'get'>;
    await putOnce(s, 'a.txt', Buffer.from('x'), 'text/plain');
    await expect(putOnce(s, 'a.txt', Buffer.from('x'), 'text/plain')).resolves.toBeUndefined();
    await expect(putOnce(s, 'a.txt', Buffer.from('y'), 'text/plain')).rejects.toThrow('EEXIST');
  });
});
