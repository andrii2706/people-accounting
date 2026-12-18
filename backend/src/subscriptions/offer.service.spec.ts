import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceContract } from './service-contract.entity.js';
import { wire } from '../../test/wiring.js';
import type { KepVerifierService } from '../kep/kep-verifier.service.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { UploadGuardService } from '../security/upload-guard.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type { StorageService } from '../storage/storage.service.js';
import { OfferSignature } from './offer-signature.entity.js';
import { HeadSignerService } from './head-signer.service.js';
import { OfferGateService } from './offer-gate.service.js';
import { OfferService } from './offer.service.js';
import type { SubscriptionsService } from './subscriptions.service.js';
import { TERMS_VERSION } from './terms.constants.js';
import type { MailService } from '../notifications/mail.service.js';
import { SignupRequest } from '../signup/signup-request.entity.js';
import { User } from '../users/user.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { ContractMailOutbox } from './contract-mail-outbox.entity.js';
import { ContractMailService } from './contract-mail.service.js';

const DIRECTOR = {
  id: 'u-dir',
  email: 'boss@example.com',
  fullName: 'Вигаданий Директор Тестович',
  role: 'DIRECTOR',
  legalEntityId: 'le1',
} as AuthUser;
const SIGNER = {
  fullName: 'Вигаданий Директор Тестович',
  drfoMasked: '12******90',
  edrpou: '',
  issuer: 'Тестовий КНЕДП',
};

let w: ReturnType<typeof wire>;
let kep: { verify: ReturnType<typeof vi.fn> };
let stored: string[];
let files: Map<string, Buffer>;
let service: OfferService;
let contractMail: ContractMailService;
let mailSend: ReturnType<typeof vi.fn>;
const rows = () => w.db.getRepository<OfferSignature>(OfferSignature);
const letters = () => w.db.getRepository<ContractMailOutbox>(ContractMailOutbox).rows;
/** Lets the fire-and-forget try after the signing finish. */
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  w = wire();
  w.db.getRepository<LegalEntity>(LegalEntity).rows[0].billingRequired = true;
  // the head in the card is written as in a signature: «Ім’я ПРІЗВИЩЕ»
  w.db.getRepository<LegalEntity>(LegalEntity).rows[0].headName = 'Директор ВИГАДАНИЙ';
  kep = { verify: vi.fn(async () => ({ signer: SIGNER, level: 'QUALIFIED', der: Buffer.from('p7s') })) };
  stored = [];
  files = new Map();
  mailSend = vi.fn(async () => true);
  // the real outbox, its mail a spy; SMTP «configured», so the try right after the signing really runs
  contractMail = new ContractMailService(
    w.db.getRepository(ContractMailOutbox) as never,
    rows() as never,
    w.db.getRepository(SignupRequest) as never,
    w.db.getRepository(ServiceContract) as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(User) as never,
    w.db.getRepository(BillingSettings) as never,
    { configured: true, send: mailSend } as unknown as MailService,
    { get: async () => Buffer.from('stored') } as unknown as StorageService,
    w.audit,
  );
  w.db.getRepository(BillingSettings).seed({ id: 1, contractsEmails: 'contracts@example.com' });
  const heads = new HeadSignerService(w.legalEntities);
  (heads as unknown as { env: object }).env = {
    ...(heads as unknown as { env: object }).env,
    companyRegistryUrl: '',
  };
  const gate = new OfferGateService(
    w.db.getRepository(LegalEntity) as never,
    { available: true } as unknown as KepVerifierService,
  );
  service = new OfferService(
    rows() as never,
    w.db.getRepository(LegalEntity) as never,
    {
      terms: async () => ({ version: TERMS_VERSION, title: 'Оферта', intro: 'Вступ', sections: [], seller: {} }),
    } as unknown as SubscriptionsService,
    heads,
    kep as unknown as KepVerifierService,
    gate,
    {
      put: async (key: string, data: Buffer) => {
        if (files.has(key)) throw new Error(`write-once: ${key}`);
        stored.push(key);
        files.set(key, data);
      },
      get: async (key: string) => {
        const data = files.get(key);
        if (!data) throw new NotFoundException('Файл не знайдено у сховищі');
        return data;
      },
    } as unknown as StorageService,
    w.audit,
    { assertSafe: vi.fn() } as unknown as UploadGuardService,
    contractMail,
  );
  const env = (service as unknown as { env: object }).env;
  (service as unknown as { env: object }).env = { ...env, companyRegistryUrl: '' };
});

describe('OfferService', () => {
  it('статус до підпису: потрібно, не підписано, керівник може підписати', async () => {
    const st = await service.status(DIRECTOR);
    expect(st).toMatchObject({
      version: TERMS_VERSION,
      signed: false,
      canSign: true,
      entityName: 'ТОВ «Вигадана компанія»',
    });
  });

  it('a signing that failed after its .p7s was stored can be signed again', async () => {
    const doc = await service.document(DIRECTOR);
    // an earlier try wrote its .p7s, then its database update failed
    files.set(`offers/le1/${doc.id}.pdf.p7s`, Buffer.from('earlier'));
    const st = await service.sign(DIRECTOR, doc.id, Buffer.from('sig').toString('base64'));
    expect(st.signed).toBe(true);
    expect(rows().rows[0].signatureKey).toMatch(/^offers\/le1\/[0-9a-f-]+\.pdf\.[0-9a-f]{12}\.p7s$/);
  });

  it('документ → підпис керівника → підписано, доказ збережено, у журналі OFFER_SIGNED', async () => {
    const doc = await service.document(DIRECTOR);
    expect(rows().rows[0].document).toContain('Оферта');
    const st = await service.sign(DIRECTOR, doc.id, Buffer.from('sig').toString('base64'));
    expect(st).toMatchObject({ signed: true, signerName: SIGNER.fullName });
    expect(stored).toEqual([`offers/le1/${doc.id}.pdf`, `offers/le1/${doc.id}.pdf.p7s`]);
    expect(w.db.getRepository<LegalEntity>(LegalEntity).rows[0].offerVersion).toBe(TERMS_VERSION);
    expect((await service.sign(DIRECTOR, doc.id, 'eA==')).signed).toBe(true);
  });

  it('підпис ставить у чергу рівно один лист постачальнику — в тій самій транзакції; повторний підпис — жодного', async () => {
    const doc = await service.document(DIRECTOR);
    const before = w.db.transactions;
    await service.sign(DIRECTOR, doc.id, Buffer.from('sig').toString('base64'));
    expect(w.db.transactions).toBe(before + 1);
    expect(letters()).toHaveLength(1);
    expect(letters()[0]).toMatchObject({ kind: 'OFFER', sourceId: doc.id, legalEntityId: 'le1', requestedById: null });
    await settle();
    expect(letters()[0].status).toBe('SENT');
    expect(mailSend).toHaveBeenCalledTimes(1);
    await service.sign(DIRECTOR, doc.id, Buffer.from('sig').toString('base64'));
    expect(letters()).toHaveLength(1);
  });

  it('помилка пошти не зриває підписання: оферту підписано, лист чекає повтору', async () => {
    mailSend.mockRejectedValue(Object.assign(new Error('down'), { code: 'ECONNECTION' }));
    const doc = await service.document(DIRECTOR);
    const st = await service.sign(DIRECTOR, doc.id, Buffer.from('sig').toString('base64'));
    await settle();
    expect(st.signed).toBe(true);
    expect(letters()[0]).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'Error · ECONNECTION' });
  });

  it('підписав не керівник чи ключ іншої організації — пояснення', async () => {
    const doc = await service.document(DIRECTOR);
    kep.verify.mockResolvedValueOnce({
      signer: { ...SIGNER, fullName: 'Інша Особа' },
      level: 'QUALIFIED',
      der: Buffer.from('x'),
    });
    await expect(service.sign(DIRECTOR, doc.id, 'eA==')).rejects.toThrow('Оферту підписує керівник');
    kep.verify.mockResolvedValueOnce({
      signer: { ...SIGNER, edrpou: '99999999' },
      level: 'QUALIFIED',
      der: Buffer.from('x'),
    });
    await expect(service.sign(DIRECTOR, doc.id, 'eA==')).rejects.toThrow('іншій організації');
  });

  it('кадровик не підписує; без керівника в картці — спершу заповнити; стара редакція — сформувати знову', async () => {
    await expect(service.document({ ...DIRECTOR, role: 'HR' })).rejects.toThrow('підписує керівник');
    const doc = await service.document(DIRECTOR);
    rows().rows[0].termsVersion = 'old';
    await expect(service.sign(DIRECTOR, doc.id, 'eA==')).rejects.toThrow('Оферта оновилася');
    await expect(service.sign(DIRECTOR, 'nope', 'eA==')).rejects.toThrow('Документ не знайдено');
    w.db.getRepository<LegalEntity>(LegalEntity).rows[0].headName = '';
    await expect(service.document(DIRECTOR)).rejects.toThrow('не вказано керівника');
    await expect(service.document({ ...DIRECTOR, legalEntityId: null })).rejects.toThrow('додайте юридичну особу');
  });
});

/** A fake KEP check that accepts a «signature» only if it is the very bytes it is asked to check. */
function strictKep() {
  kep.verify.mockImplementation(async (document: Buffer, signature: Buffer) => {
    if (!document.equals(signature)) {
      throw new BadRequestException('Підпис зроблено під інший документ (хеш не збігається)');
    }
    return { signer: SIGNER, level: 'QUALIFIED', der: Buffer.from('p7s') };
  });
}

describe('OfferService: документ — PDF, підписують збережені байти', () => {
  it('document is a stored PDF', async () => {
    const doc = await service.document(DIRECTOR);
    const bytes = Buffer.from(doc.content, 'base64');
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const { edrpou } = w.db.getRepository<LegalEntity>(LegalEntity).rows[0];
    expect(doc.fileName).toBe(`oferta-${edrpou}-${TERMS_VERSION}.pdf`);
    const row = rows().rows[0];
    expect(row.documentKey).toBe(`offers/le1/${doc.id}.pdf`);
    expect(files.get(row.documentKey!)!.equals(bytes)).toBe(true);
    const { createHash } = await import('node:crypto');
    expect(row.documentSha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('re-forming returns the same document (a reload must not make the downloaded file stale)', async () => {
    strictKep();
    const first = await service.document(DIRECTOR);
    const again = await service.document(DIRECTOR);
    expect(again.id).toBe(first.id);
    expect(again.content).toBe(first.content);
    expect(rows().rows).toHaveLength(1);
    // the head signed the file downloaded before the reload: it is accepted
    const st = await service.sign(DIRECTOR, again.id, first.content);
    expect(st.signed).toBe(true);
  });

  it('a changed card forms a new document', async () => {
    const first = await service.document(DIRECTOR);
    w.db.getRepository<LegalEntity>(LegalEntity).rows[0].headName = 'Інший КЕРІВНИК';
    const second = await service.document(DIRECTOR);
    expect(second.id).not.toBe(first.id);
    expect(second.content).not.toBe(first.content);
  });

  it('the signature is checked over the stored bytes; an edited PDF is refused', async () => {
    strictKep();
    const doc = await service.document(DIRECTOR);
    const edited = Buffer.from(doc.content, 'base64');
    edited[edited.length - 10] ^= 0x01;
    await expect(service.sign(DIRECTOR, doc.id, edited.toString('base64'))).rejects.toThrow('хеш не збігається');
    expect(rows().rows[0].status).toBe('PENDING');
    expect(kep.verify.mock.calls[0][0].equals(files.get(`offers/le1/${doc.id}.pdf`))).toBe(true);
    expect((await service.sign(DIRECTOR, doc.id, doc.content)).signed).toBe(true);
    expect(rows().rows[0].signatureKey).toBe(`offers/le1/${doc.id}.pdf.p7s`);
  });

  it('status.required is false for CONTRACT basis', async () => {
    const entity = w.db.getRepository<LegalEntity>(LegalEntity).rows.find((e) => e.id === 'le1')!;
    entity.billingRequired = true;
    expect((await service.status(DIRECTOR)).required).toBe(true);
    entity.contractBasis = 'CONTRACT';
    expect((await service.status(DIRECTOR)).required).toBe(false);
  });

  it('status.openDocument: after forming — true, after signing — false', async () => {
    expect((await service.status(DIRECTOR)).openDocument).toBe(false);
    const doc = await service.document(DIRECTOR);
    expect((await service.status(DIRECTOR)).openDocument).toBe(true);
    await service.sign(DIRECTOR, doc.id, Buffer.from('sig').toString('base64'));
    expect((await service.status(DIRECTOR)).openDocument).toBe(false);
  });

  it('legacy text row still signs over its text and keeps .txt proof', async () => {
    const id = 'c0000000-0000-4000-8000-000000000001';
    rows().seed({
      id,
      legalEntityId: 'le1',
      termsVersion: TERMS_VERSION,
      document: 'Оферта\nАкцепт\n',
      documentSha256: 'x',
      documentKey: null,
      status: 'PENDING',
      createdAt: new Date(),
    });
    await service.sign(DIRECTOR, id, Buffer.from('sig').toString('base64'));
    expect(kep.verify.mock.calls[0][0].toString('utf8')).toBe('Оферта\nАкцепт\n');
    expect(stored).toEqual([`offers/le1/${id}.txt`, `offers/le1/${id}.txt.p7s`]);
  });
});
