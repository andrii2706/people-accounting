import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../test/fake-db.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { StorageService } from '../storage/storage.service.js';
import { OfferSignature } from '../subscriptions/offer-signature.entity.js';
import { TERMS_VERSION } from '../subscriptions/terms.constants.js';
import { IntegrationService } from './integration.service.js';

let db: FakeDb;
let get: ReturnType<typeof vi.fn>;
let s: IntegrationService;

// fictional companies only
beforeEach(() => {
  db = new FakeDb();
  db.getRepository(LegalEntity).seed(
    { id: 'le1', fullName: 'ТОВ «Вигадана»', edrpou: '12345678' } as never,
    { id: 'le2', fullName: 'ТОВ «Стара редакція»', edrpou: '22222222' } as never,
    { id: 'le3', fullName: 'ТОВ «Не підписала»', edrpou: '33333333' } as never,
  );
  const sig = (o: Partial<OfferSignature>) =>
    ({
      document: 'Текст оферти',
      documentSha256: 'x',
      signerName: 'Вигаданий Петро',
      signerDrfoMasked: '12****90',
      kepLevel: 'QES',
      ...o,
    }) as never;
  db.getRepository(OfferSignature).seed(
    sig({
      id: 's1',
      legalEntityId: 'le1',
      termsVersion: TERMS_VERSION,
      status: 'SIGNED',
      signedAt: new Date('2026-11-20T10:00:00Z'),
      signatureKey: 'offers/le1/s1.txt.p7s',
    }),
    sig({
      id: 's0',
      legalEntityId: 'le1',
      termsVersion: '2026-01-01',
      status: 'SIGNED',
      signedAt: new Date('2026-02-01T10:00:00Z'),
      signatureKey: 'offers/le1/s0.txt.p7s',
    }),
    sig({
      id: 's2',
      legalEntityId: 'le2',
      termsVersion: '2026-01-01',
      status: 'SIGNED',
      signedAt: new Date('2026-02-01T10:00:00Z'),
      signatureKey: 'offers/le2/s2.txt.p7s',
    }),
    sig({ id: 's3', legalEntityId: 'le3', termsVersion: TERMS_VERSION, status: 'PENDING', signatureKey: null }),
  );
  get = vi.fn(async () => Buffer.from('p7s'));
  s = new IntegrationService(
    db.getRepository(LegalEntity) as never,
    db.getRepository(OfferSignature) as never,
    { get } as unknown as StorageService,
  );
});

describe('IntegrationService.offers', () => {
  it('per company in the order asked: in force, older edition, only offered, unknown', async () => {
    const a = await s.offers(['12345678', '22222222', '33333333', '44444444']);
    expect(a.module).toBe('oblik');
    expect(a.currentVersion).toBe(TERMS_VERSION);
    expect(a.companies.map((c) => [c.code, c.known, c.version, c.signed, c.hasFiles])).toEqual([
      ['12345678', true, TERMS_VERSION, true, true],
      ['22222222', true, '2026-01-01', false, true],
      ['33333333', true, null, false, false],
      ['44444444', false, null, false, false],
    ]);
  });

  it('never gives the РНОКПП of the signer', async () => {
    const a = await s.offers(['12345678']);
    expect(JSON.stringify(a)).not.toContain('12****90');
  });

  it('no codes — no lookup', async () => {
    expect((await s.offers([])).companies).toEqual([]);
  });
});

describe('IntegrationService.file', () => {
  it('the text exactly as signed and the signature of the last signed offer', async () => {
    const doc = await s.file('12345678', 'document');
    expect(doc.buffer.toString('utf8')).toBe('Текст оферти');
    expect(doc.name).toBe(`Оферта 12345678 ${TERMS_VERSION}.txt`);
    const p7s = await s.file('12345678', 'signature');
    expect(get).toHaveBeenCalledWith('offers/le1/s1.txt.p7s');
    expect(p7s.name.endsWith('.txt.p7s')).toBe(true);
  });

  it('nothing signed or unknown company — 404', async () => {
    await expect(s.file('33333333', 'document')).rejects.toThrow(/Підписаної оферти немає/);
    await expect(s.file('44444444', 'signature')).rejects.toThrow(/Підписаної оферти немає/);
  });
});
