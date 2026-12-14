import { describe, expect, it } from 'vitest';
import { decryptFile, encryptFile } from './file-encryption.js';

describe('шифрування файлів (AES-256-GCM)', () => {
  it('зашифрований файл не містить відкритого вмісту і розшифровується назад', () => {
    const plain = Buffer.from('%PDF-1.7 Вигаданий військовий квиток');
    const stored = encryptFile(plain);
    expect(stored.includes(plain)).toBe(false);
    expect(stored.subarray(0, 4).toString()).toBe('MRF1');
    expect(decryptFile(stored).equals(plain)).toBe(true);
    // a new IV every time
    expect(encryptFile(plain).equals(stored)).toBe(false);
  });

  it('змінений або чужий файл — помилка', () => {
    const stored = encryptFile(Buffer.from('%PDF-1.7'));
    stored[stored.length - 1] ^= 1;
    expect(() => decryptFile(stored)).toThrow();
    expect(() => decryptFile(Buffer.from('%PDF-1.7 plain'))).toThrow('Not an encrypted file');
  });
});
