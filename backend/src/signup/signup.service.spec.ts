import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceContract } from '../subscriptions/service-contract.entity.js';
import { wire } from '../../test/wiring.js';
import { renderPdf } from '../documents/utils/pdf-document.utils.js';
import type { KepVerifierService } from '../kep/kep-verifier.service.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { UploadGuardService } from '../security/upload-guard.service.js';
import type { StorageService } from '../storage/storage.service.js';
import type { UsersService } from '../users/users.service.js';
import type { MailService } from '../notifications/mail.service.js';
import { BillingSettings } from '../subscriptions/billing-settings.entity.js';
import { ContractMailOutbox } from '../subscriptions/contract-mail-outbox.entity.js';
import { ContractMailService } from '../subscriptions/contract-mail.service.js';
import { OfferSignature } from '../subscriptions/offer-signature.entity.js';
import { User } from '../users/user.entity.js';
import { SignupRequest } from './signup-request.entity.js';
import { SignupService } from './signup.service.js';
import { buildStatement } from './utils/statement.utils.js';

/** A fictional company in the register and its fictional head. */
const COMPANY = {
  edrpou: '11223344',
  fullName: 'ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ «УЯВНА»',
  shortName: 'ТОВ «УЯВНА»',
  address: 'м. Тестове, вул. Уявна, 7',
  postalCode: '01003',
  headName: 'Іван ВИГАДАНИЙ',
  headFullName: 'ВИГАДАНИЙ ІВАН ПЕТРОВИЧ',
  terminated: false,
  kved: '62.01',
  source: 'тестовий реєстр',
};
const CHECK = {
  signer: { fullName: 'Вигаданий Іван Петрович', drfoMasked: '12******90', edrpou: '', issuer: 'Тестовий КНЕДП' },
  level: 'QUALIFIED',
  der: Buffer.from('signature'),
};

let w: ReturnType<typeof wire>;
let kep: { available: boolean; verify: ReturnType<typeof vi.fn> };
let users: Record<string, ReturnType<typeof vi.fn>>;
let sendTo: ReturnType<typeof vi.fn>;
let stored: string[];
let files: Map<string, Buffer>;
let mailSend: ReturnType<typeof vi.fn>;
const letters = () => w.db.getRepository<ContractMailOutbox>(ContractMailOutbox).rows;
/** Lets the fire-and-forget try after the approval finish. */
const settle = () => new Promise((r) => setTimeout(r, 0));
let service: SignupService;
const requests = () => w.db.getRepository<SignupRequest>(SignupRequest);

/** A fresh world: the in-memory database, the fakes and the service (the real outbox, its mail a spy). */
function setup() {
  w = wire();
  kep = { available: true, verify: vi.fn(async () => CHECK) };
  users = {
    emailTaken: vi.fn(async () => false),
    registerHead: vi.fn(async () => ({ id: 'u-new' })),
    adminEmails: vi.fn(async () => ['root@example.com']),
  };
  sendTo = vi.fn(async () => true);
  stored = [];
  files = new Map();
  vi.spyOn(w.legalEntities, 'lookup').mockResolvedValue(COMPANY);
  mailSend = vi.fn(async () => true);
  const storage = {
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
  } as unknown as StorageService;
  const contractMail = new ContractMailService(
    w.db.getRepository(ContractMailOutbox) as never,
    w.db.getRepository(OfferSignature) as never,
    requests() as never,
    w.db.getRepository(ServiceContract) as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(User) as never,
    w.db.getRepository(BillingSettings) as never,
    { configured: true, send: mailSend } as unknown as MailService,
    storage,
    w.audit,
  );
  w.db.getRepository(BillingSettings).seed({ id: 1, contractsEmails: 'contracts@example.com' });
  service = new SignupService(
    requests() as never,
    w.db.getRepository(LegalEntity) as never,
    kep as unknown as KepVerifierService,
    w.legalEntities,
    users as unknown as UsersService,
    { sendTo } as unknown as NotificationsService,
    storage,
    w.audit,
    { assertSafe: vi.fn() } as unknown as UploadGuardService,
    contractMail,
  );
  const env = (service as unknown as { env: object }).env;
  (service as unknown as { env: object }).env = {
    ...env,
    selfSignupEnabled: true,
    companyRegistryUrl: 'https://registry.example.com/{code}',
  };
}

beforeEach(setup);

async function statement(over: Record<string, unknown> = {}) {
  return service.statement({ edrpou: '11223344', email: ' Head@Example.com ', ...over } as never, '10.0.0.1');
}

describe('SignupService: заява', () => {
  it('вимкнено — «не знайдено»; увімкнено — інформація для форми', async () => {
    expect(service.info().enabled).toBe(true);
    (service as unknown as { env: object }).env = {
      ...(service as unknown as { env: object }).env,
      selfSignupEnabled: false,
    };
    await expect(statement()).rejects.toThrow('реєстрацію вимкнено');
  });

  it('заява з номером, кодом і email; бот (приховане поле) — одразу недійсна', async () => {
    const st = await statement();
    expect(requests().rows[0].document).toContain('11223344');
    expect(requests().rows[0]).toMatchObject({ email: 'head@example.com', status: 'PENDING' });
    expect(requests().rows[0].documentSha256).toHaveLength(64);
    await statement({ website: 'spam' });
    expect(requests().rows[1].status).toBe('EXPIRED');
  });
});

describe('SignupService.sign', () => {
  it('підписав керівник за ЄДР — юрособа з ЄДР, директор, доказ підпису збережено', async () => {
    const st = await statement();
    const res = await service.sign(st.id, Buffer.from('sig').toString('base64'));
    expect(res.message).toContain('тимчасовий пароль');
    const entity = w.db.getRepository<LegalEntity>(LegalEntity).rows.find((e) => e.edrpou === '11223344')!;
    expect(entity).toMatchObject({ shortName: 'ТОВ «УЯВНА»', billingRequired: true, headUserId: 'u-new' });
    expect(users.registerHead).toHaveBeenCalledWith('Вигаданий Іван Петрович', 'head@example.com', entity.id);
    expect(stored).toEqual([`signups/${st.id}/statement.pdf`, `signups/${st.id}/statement.pdf.p7s`]);
    expect(requests().rows[0]).toMatchObject({ status: 'APPROVED', signerName: 'Вигаданий Іван Петрович' });
    await expect(service.sign(st.id, 'x')).rejects.toThrow('Заява недійсна');
  });

  it('підписав не керівник — відмова 403, спроба збережена, лист адміністраторам', async () => {
    kep.verify.mockResolvedValue({ ...CHECK, signer: { ...CHECK.signer, fullName: 'Інша Особа' } });
    const st = await statement();
    await expect(service.sign(st.id, 'eA==')).rejects.toMatchObject({ response: { code: 'SIGNUP_REJECTED' } });
    expect(requests().rows[0]).toMatchObject({ status: 'REJECTED', reason: 'NOT_HEAD' });
    await vi.waitFor(() => expect(sendTo).toHaveBeenCalled());
    expect(sendTo.mock.calls[0][2]).toContain('Код ЄДРПОУ: 11223344');
  });

  it('інші причини відмови: код у сертифікаті, припинена, вже є, немає в ЄДР, недійсний підпис', async () => {
    const cases: [() => void, string][] = [
      [
        () => kep.verify.mockResolvedValue({ ...CHECK, signer: { ...CHECK.signer, edrpou: '99999999' } }),
        'CERT_EDRPOU_MISMATCH',
      ],
      [() => vi.spyOn(w.legalEntities, 'lookup').mockResolvedValue({ ...COMPANY, terminated: true }), 'TERMINATED'],
      [() => w.db.getRepository(LegalEntity).seed({ edrpou: '11223344', fullName: 'x' } as never), 'ENTITY_EXISTS'],
      [() => vi.spyOn(w.legalEntities, 'lookup').mockRejectedValue(new NotFoundException()), 'NOT_IN_REGISTRY'],
      [() => kep.verify.mockRejectedValue(new Error('bad cms')), 'SIGNATURE_INVALID'],
    ];
    for (const [arrange, reason] of cases) {
      w = wire();
      vi.spyOn(w.legalEntities, 'lookup').mockResolvedValue(COMPANY);
      kep.verify.mockResolvedValue(CHECK);
      (service as unknown as Record<string, unknown>).requests = requests();
      (service as unknown as Record<string, unknown>).entities = w.db.getRepository(LegalEntity);
      (service as unknown as Record<string, unknown>).legalEntities = w.legalEntities;
      (service as unknown as Record<string, unknown>).audit = w.audit;
      arrange();
      const st = await statement();
      await expect(service.sign(st.id, 'eA==')).rejects.toMatchObject({ response: { code: 'SIGNUP_REJECTED' } });
      expect(requests().rows[0].reason).toBe(reason);
    }
  });

  it('ЄДР чи бібліотека КЕП недоступні — заява лишається дійсною', async () => {
    const st = await statement();
    vi.spyOn(w.legalEntities, 'lookup').mockRejectedValueOnce(new ServiceUnavailableException());
    await expect(service.sign(st.id, 'eA==')).rejects.toThrow('ЄДР зараз не відповідає');
    kep.verify.mockRejectedValueOnce(new ServiceUnavailableException('КЕП недоступний'));
    await expect(service.sign(st.id, 'eA==')).rejects.toThrow('КЕП недоступний');
    expect(requests().rows[0].status).toBe('PENDING');
  });

  it('email уже зайнятий — підказка; строк заяви минув — нова', async () => {
    users.emailTaken.mockResolvedValueOnce(true);
    const st = await statement();
    await expect(service.sign(st.id, 'eA==')).rejects.toThrow('email уже використовується');
    requests().rows[0].expiresAt = new Date(Date.now() - 1000);
    await expect(service.sign(st.id, 'eA==')).rejects.toThrow('сформуйте нову');
    expect(requests().rows[0].status).toBe('EXPIRED');
  });

  it('список спроб для адміністратора: лише розглянуті', async () => {
    const ok = await statement();
    await service.sign(ok.id, 'eA==');
    await statement();
    const list = await service.list();
    expect(list.map((r) => r.status)).toEqual(['APPROVED']);
    expect(await service.refusedSince(new Date(0))).toEqual([]);
  });
});

/** A fake KEP check that accepts a «signature» only if it is the very bytes it is asked to check. */
function strictKep() {
  kep.verify.mockImplementation(async (document: Buffer, signature: Buffer) => {
    if (!document.equals(signature)) {
      throw new BadRequestException('Підпис зроблено під інший документ (хеш не збігається)');
    }
    return CHECK;
  });
}

describe('SignupService: заява — PDF, підписують збережені байти', () => {
  it('statement is a stored PDF', async () => {
    const st = await statement();
    const bytes = Buffer.from(st.content, 'base64');
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(st.fileName).toBe('zayava-reiestratsiia-11223344.pdf');
    const row = requests().rows[0];
    expect(row.documentKey).toBe(`signups/${st.id}/statement.pdf`);
    expect(files.get(row.documentKey!)!.equals(bytes)).toBe(true);
    const { createHash } = await import('node:crypto');
    expect(row.documentSha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(row.document).toContain('Номер заяви: ' + st.id);
  });

  it('re-forming with the same code and e-mail returns the same statement', async () => {
    const first = await statement();
    const second = await statement({ email: 'head@example.com' });
    expect(second.id).toBe(first.id);
    expect(second.content).toBe(first.content);
    expect(requests().rows).toHaveLength(1);
    expect(stored).toHaveLength(1);
  });

  it('a statement about to expire is not handed out again — a new one leaves time to sign', async () => {
    const first = await statement();
    // formed 25 minutes ago: 5 minutes are left, too few to sign with a key
    requests().rows[0].expiresAt = new Date(Date.now() + 5 * 60_000);
    const second = await statement();
    expect(second.id).not.toBe(first.id);
  });

  it('another e-mail or an expired statement forms a new one', async () => {
    const first = await statement();
    expect((await statement({ email: 'other@example.com' })).id).not.toBe(first.id);
    requests().rows[0].expiresAt = new Date(Date.now() - 1000);
    expect((await statement()).id).not.toBe(first.id);
  });

  it('bot statement is not stored', async () => {
    const st = await statement({ website: 'spam' });
    expect(Buffer.from(st.content, 'base64').subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(stored).toEqual([]);
    expect(requests().rows[0]).toMatchObject({ status: 'EXPIRED', documentKey: null });
  });

  it('the signature is checked over the stored bytes', async () => {
    strictKep();
    const st = await statement();
    const res = await service.sign(st.id, st.content);
    expect(res.message).toContain('Підпис керівника підтверджено');
    expect(kep.verify.mock.calls[0][0].equals(files.get(`signups/${st.id}/statement.pdf`))).toBe(true);
  });

  it('a signature of a re-rendered statement is refused', async () => {
    strictKep();
    const st = await statement();
    const row = requests().rows[0];
    const rerendered = await renderPdf(
      buildStatement({
        id: row.id,
        edrpou: row.edrpou,
        email: row.email,
        createdAt: new Date(row.createdAt.getTime() + 60_000),
      }),
      { id: row.id, createdAt: new Date(row.createdAt.getTime() + 60_000) },
    );
    await expect(service.sign(st.id, rerendered.toString('base64'))).rejects.toMatchObject({
      response: { code: 'SIGNUP_REJECTED' },
    });
    expect(requests().rows[0]).toMatchObject({ status: 'REJECTED', reason: 'SIGNATURE_INVALID' });
  });

  it('proof is statement.pdf.p7s', async () => {
    const st = await statement();
    await service.sign(st.id, Buffer.from('sig').toString('base64'));
    expect(requests().rows[0].signatureKey).toBe(`signups/${st.id}/statement.pdf.p7s`);
    expect(files.get(`signups/${st.id}/statement.pdf.p7s`)!.equals(CHECK.der)).toBe(true);
  });

  it('legacy text row still signs and keeps .txt proof', async () => {
    const id = 'b0000000-0000-4000-8000-000000000001';
    requests().seed({
      id,
      edrpou: '11223344',
      email: 'head@example.com',
      document: 'ЗАЯВА\nКод за ЄДРПОУ: 11223344\n',
      documentSha256: 'x',
      documentKey: null,
      status: 'PENDING',
      ip: '',
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
    await service.sign(id, Buffer.from('sig').toString('base64'));
    expect(kep.verify.mock.calls[0][0].toString('utf8')).toBe('ЗАЯВА\nКод за ЄДРПОУ: 11223344\n');
    expect(stored).toEqual([`signups/${id}/statement.txt`, `signups/${id}/statement.txt.p7s`]);
    expect(requests().rows[0].signatureKey).toBe(`signups/${id}/statement.txt.p7s`);
  });
});

describe('SignupService: the signed statement goes to the vendor', () => {
  it('a signing that failed after its .p7s was stored can be signed again', async () => {
    const st = await statement();
    files.set(`signups/${st.id}/statement.pdf.p7s`, Buffer.from('earlier'));
    await service.sign(st.id, Buffer.from('sig').toString('base64'));
    expect(requests().rows[0].status).toBe('APPROVED');
    expect(requests().rows[0].signatureKey).toMatch(/statement\.pdf\.[0-9a-f]{12}\.p7s$/);
    await settle();
    expect(letters()[0].status).toBe('SENT');
  });

  it('approved → exactly one SIGNUP letter for the new legal entity, queued in the approving transaction', async () => {
    const st = await statement();
    const before = w.db.transactions;
    await service.sign(st.id, Buffer.from('sig').toString('base64'));
    expect(w.db.transactions).toBe(before + 1);
    const entity = w.db.getRepository<LegalEntity>(LegalEntity).rows.find((e) => e.edrpou === '11223344')!;
    expect(letters()).toHaveLength(1);
    expect(letters()[0]).toMatchObject({
      kind: 'SIGNUP',
      sourceId: st.id,
      legalEntityId: entity.id,
      requestedById: null,
    });
    await settle();
    expect(letters()[0].status).toBe('SENT');
    const [, subject, , attachments] = mailSend.mock.calls[0] as [string[], string, string, { filename: string }[]];
    expect(subject).toBe('Заява про реєстрацію: ТОВ «УЯВНА», ЄДРПОУ 11223344');
    expect(attachments.map((a) => a.filename)).toEqual([
      'zayava-reiestratsiia-11223344.pdf',
      'zayava-reiestratsiia-11223344.pdf.p7s',
    ]);
  });

  it('each refusal → no letter to the vendor', async () => {
    const cases: (() => void)[] = [
      () => kep.verify.mockResolvedValue({ ...CHECK, signer: { ...CHECK.signer, fullName: 'Інша Особа' } }),
      () => kep.verify.mockResolvedValue({ ...CHECK, signer: { ...CHECK.signer, edrpou: '99999999' } }),
      () => vi.spyOn(w.legalEntities, 'lookup').mockResolvedValue({ ...COMPANY, terminated: true }),
      () => w.db.getRepository(LegalEntity).seed({ edrpou: '11223344', fullName: 'x' } as never),
      () => vi.spyOn(w.legalEntities, 'lookup').mockRejectedValue(new NotFoundException()),
      () => kep.verify.mockRejectedValue(new Error('bad cms')),
    ];
    for (const arrange of cases) {
      setup();
      arrange();
      const st = await statement();
      await expect(service.sign(st.id, 'eA==')).rejects.toMatchObject({ response: { code: 'SIGNUP_REJECTED' } });
      await settle();
      expect(letters()).toHaveLength(0);
      expect(mailSend).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Заява про реєстрацію'),
        expect.anything(),
        expect.anything(),
      );
    }
  });

  it('a mail that throws does not fail the approval', async () => {
    mailSend.mockRejectedValue(Object.assign(new Error('down'), { code: 'ECONNECTION' }));
    const st = await statement();
    const res = await service.sign(st.id, Buffer.from('sig').toString('base64'));
    await settle();
    expect(res.message).toContain('Підпис керівника підтверджено');
    expect(requests().rows[0].status).toBe('APPROVED');
    expect(letters()[0]).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'Error · ECONNECTION' });
  });
});
