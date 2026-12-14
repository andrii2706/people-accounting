import { describe, expect, it } from 'vitest';
import { MAX_OFFER_CODES } from '../integration.constants.js';
import { offerStatus, parseCodes } from './offer-status.utils.js';

describe('parseCodes', () => {
  it('distinct codes, spaces and empty parts ignored', () => {
    expect(parseCodes(' 12345678, 1234567890,,12345678 ')).toEqual(['12345678', '1234567890']);
    expect(parseCodes(undefined)).toEqual([]);
  });

  it('a wrong code or too many — refused before any lookup', () => {
    expect(() => parseCodes('1234')).toThrow(/8 цифр/);
    expect(() => parseCodes("12345678' OR 1=1")).toThrow(/8 цифр/);
    const many = Array.from({ length: MAX_OFFER_CODES + 1 }, (_, i) => String(10_000_000 + i)).join(',');
    expect(() => parseCodes(many)).toThrow(/Не більше/);
  });
});

describe('offerStatus', () => {
  const row = {
    termsVersion: '2026-11-12',
    signedAt: new Date('2026-11-20T10:00:00Z'),
    signerName: 'Вигаданий Петро Іванович',
    kepLevel: 'QES' as never,
    signatureKey: 'offers/le1/s1.txt.p7s',
  };

  it('the edition in force signed', () => {
    expect(offerStatus('12345678', true, row, '2026-11-12')).toEqual({
      code: '12345678',
      known: true,
      version: '2026-11-12',
      signed: true,
      signedAt: '2026-11-20T10:00:00.000Z',
      signerName: 'Вигаданий Петро Іванович',
      kepLevel: 'QES',
      hasFiles: true,
    });
  });

  it('an older edition — not signed, but shown which one', () => {
    const s = offerStatus('12345678', true, { ...row, termsVersion: '2026-01-01' }, '2026-11-12');
    expect(s.signed).toBe(false);
    expect(s.version).toBe('2026-01-01');
  });

  it('never signed and unknown company', () => {
    expect(offerStatus('12345678', true, null, '2026-11-12')).toMatchObject({
      version: null,
      signed: false,
      hasFiles: false,
    });
    expect(offerStatus('87654321', false, null, '2026-11-12')).toMatchObject({ known: false, signerName: '' });
  });
});
