import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wire } from '../../test/wiring.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import type { KepVerifierService } from '../kep/kep-verifier.service.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { MailService } from '../notifications/mail.service.js';
import type { UploadGuardService } from '../security/upload-guard.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type { KepCheck } from '../shared/interfaces/kep.interface.js';
import type { MailAttachment } from '../shared/interfaces/mail.interface.js';
import { SignupRequest } from '../signup/signup-request.entity.js';
import type { StorageService } from '../storage/storage.service.js';
import { User } from '../users/user.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { ContractMailOutbox } from './contract-mail-outbox.entity.js';
import { ContractMailService } from './contract-mail.service.js';
import { HeadSignerService } from './head-signer.service.js';
import type { OfferGateService } from './offer-gate.service.js';
import { OfferSignature } from './offer-signature.entity.js';
import { ServiceContract } from './service-contract.entity.js';
import { ServiceContractService } from './service-contract.service.js';

const VENDOR = { id: 'u-vendor', email: 'vendor@example.com', fullName: 'Постачальник', role: 'VENDOR' } as AuthUser;
const PDF = Buffer.from('%PDF-1.7\nДоговір про надання послуг № 12/2026\n%%EOF\n', 'utf8');
const DOCX = Buffer.from('PK\x03\x04 a docx', 'latin1');
const CUSTOMER_P7S = Buffer.from([0x30, 0x82, 0x01, 0x01]);
const VENDOR_P7S = Buffer.from([0x30, 0x82, 0x02, 0x02]);
const DTO = { legalEntityId: 'le1', number: '12/2026', date: '2026-12-18' };

let w: ReturnType<typeof wire>;
let files: Map<string, Buffer>;
let mailSend: ReturnType<typeof vi.fn>;
let gate: { forget: ReturnType<typeof vi.fn> };
let signers: Map<string, string>;
let service: ServiceContractService;
const contracts = () => w.db.getRepository<ServiceContract>(ServiceContract);
const outbox = () => w.db.getRepository<ContractMailOutbox>(ContractMailOutbox).rows;
const file = (buffer: Buffer, originalname: string) => ({ buffer, originalname });
const settle = () => new Promise((r) => setTimeout(r, 0));

/** The KEP check: only a signature of the stored PDF verifies; the signer follows the .p7s. */
const kep = {
  verify: vi.fn(async (document: Buffer, signature: Buffer): Promise<KepCheck> => {
    if (!document.equals(PDF)) throw new BadRequestException('Підпис не відповідає документу');
    return {
      signer: {
        fullName: signers.get(signature.toString('hex')) ?? 'Невідома Особа',
        edrpou: '',
        drfoMasked: '',
        issuer: 'Тестовий КНЕДП',
        serial: '1',
        signedAt: null,
      },
      level: 'QUALIFIED',
      der: signature,
    } as KepCheck;
  }),
};

beforeEach(() => {
  w = wire();
  files = new Map();
  signers = new Map([
    [CUSTOMER_P7S.toString('hex'), 'Вигаданий Директор Тестович'],
    [VENDOR_P7S.toString('hex'), 'Вигаданий Постачальник Петрович'],
  ]);
  mailSend = vi.fn(async () => true);
  gate = { forget: vi.fn() };
  const storage = {
    put: async (key: string, data: Buffer) => {
      if (files.has(key)) throw new Error(`write-once: ${key}`);
      files.set(key, data);
    },
    get: async (key: string) => {
      const data = files.get(key);
      if (!data) throw new NotFoundException('Файл не знайдено у сховищі');
      return data;
    },
  } as unknown as StorageService;
  w.db.getRepository(BillingSettings).seed({
    id: 1,
    contractsEmails: 'contracts@example.com',
    seller: { code: '87654321', signerName: 'Постачальник ВИГАДАНИЙ' },
  } as never);
  const contractMail = new ContractMailService(
    w.db.getRepository(ContractMailOutbox) as never,
    w.db.getRepository(OfferSignature) as never,
    w.db.getRepository(SignupRequest) as never,
    contracts() as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(User) as never,
    w.db.getRepository(BillingSettings) as never,
    { configured: true, send: mailSend } as unknown as MailService,
    storage,
    w.audit,
  );
  // the card keeps the head in the signature form «Ім'я ПРІЗВИЩЕ»
  w.db.getRepository<LegalEntity>(LegalEntity).rows.find((e) => e.id === 'le1')!.headName = 'Директор ВИГАДАНИЙ';
  const heads = new HeadSignerService(w.legalEntities);
  (heads as unknown as { env: object }).env = {
    ...(heads as unknown as { env: object }).env,
    companyRegistryUrl: '',
  };
  service = new ServiceContractService(
    contracts() as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(BillingSettings) as never,
    kep as unknown as KepVerifierService,
    heads,
    storage,
    w.audit,
    { assertSafe: vi.fn() } as unknown as UploadGuardService,
    contractMail,
    gate as unknown as OfferGateService,
  );
});

describe('ServiceContractService', () => {
  it('a non-PDF upload is refused and nothing is stored', async () => {
    await expect(service.create(DTO, file(DOCX, 'dohovir.docx'), VENDOR)).rejects.toThrow(
      'Договір приймаємо лише у PDF',
    );
    await expect(service.create(DTO, undefined, VENDOR)).rejects.toThrow('Договір приймаємо лише у PDF');
    expect(files.size).toBe(0);
    expect(contracts().rows).toHaveLength(0);
  });

  it('the PDF is stored as uploaded; the contract is a DRAFT', async () => {
    const view = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    expect(view).toMatchObject({
      number: '12/2026',
      status: 'DRAFT',
      edrpou: '12345678',
      headName: 'Директор ВИГАДАНИЙ',
      customerSigned: false,
      vendorSigned: false,
    });
    expect(files.get(`contracts/le1/${view.id}.pdf`)!.equals(PDF)).toBe(true);
    expect(w.db.getRepository<AuditLog>(AuditLog).rows.at(-1)).toMatchObject({ action: 'CREATE' });
  });

  it('a .p7s of another document is refused', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    kep.verify.mockImplementationOnce(async () => {
      throw new BadRequestException('Підпис не відповідає документу');
    });
    await expect(service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR)).rejects.toThrow(
      'Підпис не відповідає документу',
    );
    expect(contracts().rows[0].customerSignatureKey).toBeNull();
  });

  it('a customer signature by someone other than the head is refused', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await expect(service.addSignature(id, 'customer', file(VENDOR_P7S, 'c.p7s'), VENDOR)).rejects.toThrow(
      'Договір підписує керівник своїм КЕП.',
    );
    expect(contracts().rows[0].customerSignatureKey).toBeNull();
  });

  it("a vendor signature by someone other than the seller's signer is refused", async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await expect(service.addSignature(id, 'vendor', file(CUSTOMER_P7S, 'v.p7s'), VENDOR)).rejects.toThrow(
      'а підписант постачальника — «Постачальник ВИГАДАНИЙ»',
    );
    expect(contracts().rows[0].vendorSignatureKey).toBeNull();
  });

  it('only the second valid signature queues the mail', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    const first = await service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR);
    expect(first).toMatchObject({ status: 'DRAFT', customerSignerName: 'Вигаданий Директор Тестович' });
    expect(outbox()).toHaveLength(0);
    const second = await service.addSignature(id, 'vendor', file(VENDOR_P7S, 'v.p7s'), VENDOR);
    expect(second).toMatchObject({ status: 'SIGNED', vendorSignerName: 'Вигаданий Постачальник Петрович' });
    expect(w.db.getRepository<LegalEntity>(LegalEntity).rows.find((e) => e.id === 'le1')!.contractBasis).toBe(
      'CONTRACT',
    );
    expect(outbox()).toHaveLength(1);
    expect(outbox()[0]).toMatchObject({ kind: 'CONTRACT', sourceId: id, legalEntityId: 'le1' });
    expect(gate.forget).toHaveBeenCalledWith('le1');
    expect(w.db.getRepository<AuditLog>(AuditLog).rows.at(-1)).toMatchObject({ action: 'CONTRACT_SIGNED' });
  });

  it('CONTRACT attachments are the PDF and both .p7s byte for byte', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await service.addSignature(id, 'vendor', file(VENDOR_P7S, 'v.p7s'), VENDOR);
    await service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR);
    await settle();
    expect(outbox()[0].status).toBe('SENT');
    const [, subject, text, attachments] = mailSend.mock.calls[0] as [string[], string, string, MailAttachment[]];
    expect(subject).toBe('Договір про надання послуг № 12/2026: ТОВ «Вигадана компанія», ЄДРПОУ 12345678');
    expect(text).toContain('Вигаданий Директор Тестович · Вигаданий Постачальник Петрович');
    expect(attachments.map((a) => [a.filename, a.contentType])).toEqual([
      ['dohovir-12-2026-12345678.pdf', 'application/pdf'],
      ['dohovir-12-2026-12345678-zamovnyk.p7s', 'application/pkcs7-signature'],
      ['dohovir-12-2026-12345678-vykonavets.p7s', 'application/pkcs7-signature'],
    ]);
    expect(attachments[0].content.equals(PDF)).toBe(true);
    expect(attachments[1].content.equals(CUSTOMER_P7S)).toBe(true);
    expect(attachments[2].content.equals(VENDOR_P7S)).toBe(true);
  });

  it('a signature that failed after its .p7s was stored can be added again', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    files.set(`contracts/le1/${id}.customer.p7s`, Buffer.from('earlier'));
    const view = await service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR);
    expect(view.customerSigned).toBe(true);
    expect(contracts().rows[0].customerSignatureKey).toMatch(/\.customer\.[0-9a-f]{12}\.p7s$/);
  });

  it('the same party twice → 409', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR);
    await expect(service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('a second contract with the same number for the entity → 409', async () => {
    await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await expect(service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR)).rejects.toMatchObject({ status: 409 });
  });

  it('a DRAFT is cancelled (a wrong upload): it is gone and its number is free again', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR);
    await service.cancel(id, VENDOR);
    expect(contracts().rows).toHaveLength(0);
    expect(w.db.getRepository<AuditLog>(AuditLog).rows.at(-1)).toMatchObject({
      entity: 'service-contract',
      entityId: id,
      action: 'DELETE',
    });
    await expect(service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR)).resolves.toMatchObject({ number: '12/2026' });
  });

  it('a SIGNED contract is not cancelled (409); an unknown one — 404', async () => {
    const { id } = await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    await service.addSignature(id, 'customer', file(CUSTOMER_P7S, 'c.p7s'), VENDOR);
    await service.addSignature(id, 'vendor', file(VENDOR_P7S, 'v.p7s'), VENDOR);
    await expect(service.cancel(id, VENDOR)).rejects.toMatchObject({ status: 409 });
    await expect(service.cancel('e0000000-0000-4000-8000-000000000009', VENDOR)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('list: the contracts with the entity, newest first', async () => {
    await service.create(DTO, file(PDF, 'dohovir.pdf'), VENDOR);
    expect(await service.list()).toEqual([
      expect.objectContaining({ entityName: 'ТОВ «Вигадана компанія»', number: '12/2026', status: 'DRAFT' }),
    ]);
  });
});
