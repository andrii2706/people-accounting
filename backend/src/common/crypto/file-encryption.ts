/**
 * Whole files encrypted by the application (AES-256-GCM, the key of the fields) before they reach the storage — a copy
 * of a military registration document is personal data, a leaked bucket or backup must not give it away.
 * Format: «MRF1» | iv (12 bytes) | tag (16 bytes) | ciphertext.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { loadEnv } from '../../config/env.js';

const MAGIC = Buffer.from('MRF1');
const IV = 12;
const TAG = 16;

export function encryptFile(plain: Buffer): Buffer {
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', loadEnv().dataKey, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), data]);
}

/** The file as uploaded; a changed or foreign one throws (the tag does not match). */
export function decryptFile(stored: Buffer): Buffer {
  if (stored.length < MAGIC.length + IV + TAG || !stored.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Not an encrypted file');
  }
  const iv = stored.subarray(MAGIC.length, MAGIC.length + IV);
  const tag = stored.subarray(MAGIC.length + IV, MAGIC.length + IV + TAG);
  const decipher = createDecipheriv('aes-256-gcm', loadEnv().dataKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(stored.subarray(MAGIC.length + IV + TAG)), decipher.final()]);
}
