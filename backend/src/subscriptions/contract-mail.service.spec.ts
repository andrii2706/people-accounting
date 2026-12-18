import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceContract } from './service-contract.entity.js';
import { wire } from '../../test/wiring.js';
import { ADMIN } from '../../test/fixtures.js';
import { ROLES } from '../common/constants/auth.constants.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { MailService } from '../notifications/mail.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type { MailAttachment } from '../shared/interfaces/mail.interface.js';
import type { StorageService } from '../storage/storage.service.js';
import { SignupRequest } from '../signup/signup-request.entity.js';
import { User } from '../users/user.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { ContractMailOutbox } from './contract-mail-outbox.entity.js';
import { ContractMailService } from './contract-mail.service.js';
import { OfferSignature } from './offer-signature.entity.js';
import { CONTRACT_MAIL_BATCH, CONTRACT_MAIL_MAX_ATTEMPTS } from './subscriptions.constants.js';
import { VendorBillingController } from './vendor-billing.controller.js';

const VENDOR = { id: 'u-vendor', email: 'vendor@example.com', fullName: 'Постачальник Тестовий', role: 'VENDOR' };
/** The document and the signature as the storage holds them — not ASCII-only, to see they pass byte for byte. */
const DOCUMENT = Buffer.from('Договір публічної оферти\nАкцепт: ТОВ «Вигадана компанія»\n', 'utf8');
const P7S = Buffer.from([0x30, 0x82, 0x01, 0x00, 0xff, 0x00, 0x7f]);

let w: ReturnType<typeof wire>;
let mail: { configured: boolean; send: ReturnType<typeof vi.fn> };
let files: Map<string, Buffer>;
let service: ContractMailService;
const outbox = () => w.db.getRepository<ContractMailOutbox>(ContractMailOutbox);
const signatures = () => w.db.getRepository<OfferSignature>(OfferSignature);

/** A signed offer of legal entity le1 with its files in the storage. */
function signed(
  id = 'a0000000-0000-4000-8000-000000000001',
  at = new Date('2026-12-15T12:05:00Z'),
  ext: '.txt' | '.pdf' = '.txt',
) {
  const key = `offers/le1/${id}${ext}.p7s`;
  files.set(`offers/le1/${id}${ext}`, DOCUMENT);
  files.set(key, P7S);
  return signatures().seed({
    id,
    legalEntityId: 'le1',
    termsVersion: '2026-11',
    document: DOCUMENT.toString('utf8'),
    documentSha256: 'x',
    status: 'SIGNED',
    signerName: 'Вигаданий Директор Тестович',
    signerDrfoMasked: '12******90',
    signerIssuer: 'Тестовий КНЕДП',
    kepLevel: 'QUALIFIED',
    signatureKey: key,
    signedAt: at,
  })[0];
}

/** Queues the letter as the signing does (in a transaction). */
async function queued(signature: OfferSignature) {
  return w.db.transaction((m) => service.enqueue('OFFER', signature.id, m as never));
}

const signups = () => w.db.getRepository<SignupRequest>(SignupRequest);

/** An approved sign-up of legal entity le1 with its statement and signature in the storage. */
function approvedSignup(id = 'b0000000-0000-4000-8000-000000000001', ext: '.pdf' | '.txt' = '.pdf') {
  files.set(`signups/${id}/statement${ext}`, DOCUMENT);
  files.set(`signups/${id}/statement${ext}.p7s`, P7S);
  return signups().seed({
    id,
    edrpou: '12345678',
    email: 'head@example.com',
    document: 'ЗАЯВА',
    documentSha256: 'x',
    documentKey: ext === '.pdf' ? `signups/${id}/statement.pdf` : null,
    status: 'APPROVED',
    signerName: 'Вигаданий Директор Тестович',
    signerDrfoMasked: '12******90',
    signerIssuer: 'Тестовий КНЕДП',
    kepLevel: 'BASIC',
    signatureKey: `signups/${id}/statement${ext}.p7s`,
    legalEntityId: 'le1',
    completedAt: new Date('2026-12-15T12:05:00Z'),
  } as never)[0];
}

beforeEach(() => {
  w = wire();
  files = new Map();
  mail = { configured: true, send: vi.fn(async () => true) };
  w.db
    .getRepository<User>(User)
    .seed(
      { ...VENDOR, isActive: true } as never,
      { id: 'u-old', email: 'former@example.com', fullName: 'Колишній', role: 'VENDOR', isActive: false } as never,
      { id: 'u-dir', email: 'boss@example.com', fullName: 'Директор', role: 'DIRECTOR', isActive: true } as never,
    );
  service = new ContractMailService(
    outbox() as never,
    signatures() as never,
    signups() as never,
    w.db.getRepository(ServiceContract) as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(User) as never,
    w.db.getRepository(BillingSettings) as never,
    mail as unknown as MailService,
    {
      get: async (key: string) => {
        const f = files.get(key);
        if (!f) throw Object.assign(new Error('Файл не знайдено у сховищі'), { name: 'NotFoundException' });
        return f;
      },
    } as unknown as StorageService,
    w.audit,
  );
  const env = (service as unknown as { env: object }).env;
  (service as unknown as { env: object }).env = {
    ...env,
    appUrl: 'https://app.example.com',
    securityAlertEmails: ['security@example.com'],
  };
});

describe('ContractMailService: the attachments follow the stored document', () => {
  it('PDF offer is mailed as .pdf + .pdf.p7s with application/pdf, byte for byte', async () => {
    const s = signed(undefined, undefined, '.pdf');
    const id = (await queued(s))!;
    expect(await service.deliver(id)).toBe('SENT');
    const [, , text, attachments] = mail.send.mock.calls[0] as [string[], string, string, MailAttachment[]];
    expect(attachments.map((a) => [a.filename, a.contentType])).toEqual([
      ['oferta-12345678-2026-11.pdf', 'application/pdf'],
      ['oferta-12345678-2026-11.pdf.p7s', 'application/pkcs7-signature'],
    ]);
    expect(attachments[0].content.equals(DOCUMENT)).toBe(true);
    expect(attachments[1].content.equals(P7S)).toBe(true);
    expect(text).toContain('(.pdf)');
    expect(text).toContain(`Номер документа: ${s.id}`);
  });

  it('legacy .txt keeps its names and type', async () => {
    const id = (await queued(signed()))!;
    await service.deliver(id);
    const [, , text, attachments] = mail.send.mock.calls[0] as [string[], string, string, MailAttachment[]];
    expect(attachments.map((a) => [a.filename, a.contentType])).toEqual([
      ['oferta-12345678-2026-11.txt', 'text/plain; charset=utf-8'],
      ['oferta-12345678-2026-11.txt.p7s', 'application/pkcs7-signature'],
    ]);
    expect(text).toContain('(.txt)');
  });

  it('«Завантажити договір» of a PDF offer: oferta-….zip with the .pdf and its .pdf.p7s', async () => {
    const s = signed(undefined, undefined, '.pdf');
    const { buffer, filename } = await service.download('OFFER', s.id, VENDOR as AuthUser);
    expect(filename).toBe('oferta-12345678-2026-11.zip');
    const zip = await JSZip.loadAsync(buffer);
    expect((await zip.file('oferta-12345678-2026-11.pdf')!.async('nodebuffer')).equals(DOCUMENT)).toBe(true);
    expect((await zip.file('oferta-12345678-2026-11.pdf.p7s')!.async('nodebuffer')).equals(P7S)).toBe(true);
  });
});

describe('ContractMailService', () => {
  it('черга: один автоматичний лист на підпис, повторно — нічого', async () => {
    const s = signed();
    expect(await queued(s)).toBeTruthy();
    expect(await queued(s)).toBeNull();
    expect(outbox().rows).toHaveLength(1);
    expect(outbox().rows[0]).toMatchObject({ status: 'PENDING', attempts: 0, requestedById: null });
  });

  it('лист: тема, обидва вкладення байт у байт зі сховища, без РНОКПП', async () => {
    const id = (await queued(signed()))!;
    expect(await service.deliver(id)).toBe('SENT');
    const [to, subject, text, attachments] = mail.send.mock.calls[0] as [string[], string, string, MailAttachment[]];
    expect(to).toEqual(['vendor@example.com']);
    expect(subject).toBe('Акцепт оферти: ТОВ «Вигадана компанія», ЄДРПОУ 12345678');
    expect(text).toContain('Вигаданий Директор Тестович');
    expect(text).toContain('Тестовий КНЕДП');
    expect(text).toContain('Підпис дійсний');
    expect(text).toContain('15.12.2026, 14:05 (за Києвом)');
    expect(text).toContain('https://app.example.com/vendor/subscriptions?entity=le1');
    expect(text).not.toContain('12******90');
    expect(text).not.toMatch(/РНОКПП|ДРФО|(?<![\w-])\d{10}(?![\w-])/);
    expect(attachments.map((a) => a.filename)).toEqual([
      'oferta-12345678-2026-11.txt',
      'oferta-12345678-2026-11.txt.p7s',
    ]);
    expect(attachments[0].content.equals(DOCUMENT)).toBe(true);
    expect(attachments[1].content.equals(P7S)).toBe(true);
    expect(outbox().rows[0]).toMatchObject({ status: 'SENT', attempts: 1, lastError: '' });
    expect(outbox().rows[0].sentAt).toBeInstanceOf(Date);
  });

  it('пошту не налаштовано: лист чекає, спроби не рахуються; після налаштування — надіслано', async () => {
    await queued(signed());
    mail.configured = false;
    await service.run();
    await service.run();
    expect(mail.send).not.toHaveBeenCalled();
    expect(outbox().rows[0]).toMatchObject({ status: 'PENDING', attempts: 0 });
    mail.configured = true;
    expect(await service.run()).toMatchObject({ sent: 1, waiting: 0 });
    expect(outbox().rows[0].status).toBe('SENT');
  });

  it('send() повернув false (пошту вимкнули між перевірками) — не SENT і спробу не зараховано', async () => {
    const id = (await queued(signed()))!;
    mail.send.mockResolvedValueOnce(false);
    expect(await service.deliver(id)).toBe('PENDING');
    expect(outbox().rows[0]).toMatchObject({ status: 'PENDING', attempts: 0, sentAt: null });
  });

  it('помилка SMTP: спроби ростуть, lastError без персональних даних; після 10 — FAILED і одне сповіщення', async () => {
    const id = (await queued(signed()))!;
    const smtp = Object.assign(new Error('550 boss@example.com Вигаданий Директор rejected'), {
      code: 'EENVELOPE',
      responseCode: 550,
      command: 'RCPT TO',
    });
    mail.send.mockImplementation(async (to: string[]) => {
      if (to.includes('security@example.com')) return true;
      throw smtp;
    });
    expect(await service.deliver(id)).toBe('PENDING');
    expect(outbox().rows[0].attempts).toBe(1);
    expect(outbox().rows[0].lastError).toBe('Error · EENVELOPE · SMTP 550 · RCPT TO');
    expect(outbox().rows[0].lastError).not.toMatch(/boss|Вигаданий/);
    for (let i = 2; i <= CONTRACT_MAIL_MAX_ATTEMPTS; i++) await service.run();
    expect(outbox().rows[0]).toMatchObject({ status: 'FAILED', attempts: CONTRACT_MAIL_MAX_ATTEMPTS });
    await service.run();
    await service.run();
    expect(outbox().rows[0].attempts).toBe(CONTRACT_MAIL_MAX_ATTEMPTS);
    const alerts = mail.send.mock.calls.filter(([to]) => (to as string[]).includes('security@example.com'));
    expect(alerts).toHaveLength(1);
    expect(alerts[0][1]).toContain('не вдалося надіслати підписаний документ');
    expect(outbox().rows[0].alertedAt).toBeInstanceOf(Date);
  });

  it('сповіщення не пішло (пошта збоїть) — наступний запуск пробує його ще раз, але лише до успіху', async () => {
    const id = (await queued(signed()))!;
    outbox().rows[0].attempts = CONTRACT_MAIL_MAX_ATTEMPTS - 1;
    mail.send.mockRejectedValue(Object.assign(new Error('down'), { code: 'ECONNECTION' }));
    expect(await service.deliver(id)).toBe('FAILED');
    expect(outbox().rows[0].alertedAt).toBeNull();
    mail.send.mockResolvedValue(true);
    expect((await service.run()).alerts).toBe(1);
    expect((await service.run()).alerts).toBe(0);
  });

  it('немає файлу у сховищі — це спроба з помилкою, а не тихий пропуск', async () => {
    const s = signed();
    files.delete(s.signatureKey!);
    const id = (await queued(s))!;
    expect(await service.deliver(id)).toBe('PENDING');
    expect(outbox().rows[0]).toMatchObject({ attempts: 1, lastError: 'NotFoundException' });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it(`пакет: не більше ${CONTRACT_MAIL_BATCH} листів за запуск, найстаріші першими`, async () => {
    for (let i = 0; i < CONTRACT_MAIL_BATCH + 5; i++) {
      const id = `a0000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      const s = signed(id, new Date(Date.UTC(2026, 0, 1 + i)));
      outbox().seed({ kind: 'OFFER', sourceId: s.id, legalEntityId: 'le1', createdAt: s.signedAt! } as never);
    }
    expect(await service.run()).toMatchObject({ sent: CONTRACT_MAIL_BATCH, waiting: 5 });
    const sentIds = outbox()
      .rows.filter((r) => r.status === 'SENT')
      .map((r) => r.sourceId);
    expect(sentIds).toContain('a0000000-0000-4000-8000-000000000000');
    expect(sentIds).not.toContain('a0000000-0000-4000-8000-000000000024');
    expect(await service.run()).toMatchObject({ sent: 5, waiting: 0 });
  });

  describe('адресати', () => {
    it('«Пошта для підписаних договорів» задано — лише ці адреси', async () => {
      w.db.getRepository(BillingSettings).seed({ id: 1, contractsEmails: 'Contracts@Example.com, owner@example.com' });
      await service.deliver((await queued(signed()))!);
      expect(mail.send.mock.calls[0][0]).toEqual(['contracts@example.com', 'owner@example.com']);
    });

    it('порожньо — активні облікові записи постачальника (не колишні, не клієнти)', async () => {
      expect(await service.recipients()).toEqual(['vendor@example.com']);
    });

    it('ні адрес, ні постачальників — нічого не надсилається, лист чекає, сторінка попереджає', async () => {
      w.db.getRepository<User>(User).rows.find((u) => u.id === VENDOR.id)!.isActive = false;
      await queued(signed());
      await service.run();
      expect(mail.send).not.toHaveBeenCalled();
      expect(outbox().rows[0]).toMatchObject({ status: 'PENDING', attempts: 0 });
      expect(await service.view()).toMatchObject({ noRecipients: true, pending: 1 });
    });
  });

  it('сторінка постачальника: стан підпису і листа по кожній юрособі', async () => {
    await service.deliver((await queued(signed()))!);
    const view = await service.view();
    expect(view).toMatchObject({ noRecipients: false, mailConfigured: true, failed: 0, pending: 0 });
    expect(view.rows.find((r) => r.legalEntityId === 'le1')).toMatchObject({
      kind: 'OFFER',
      edrpou: '12345678',
      label: '2026-11',
      signerName: 'Вигаданий Директор Тестович',
      mail: { status: 'SENT', attempts: 1 },
    });
    expect(view.rows.find((r) => r.legalEntityId === 'le2')).toMatchObject({
      kind: 'OFFER',
      sourceId: null,
      mail: null,
    });
  });

  it('view lists the sign-up statement next to the offer, a row per document', async () => {
    const s = signed();
    const r = approvedSignup();
    await queued(s);
    await service.enqueue('SIGNUP', r.id);
    mail.configured = false;
    const view = await service.view();
    const le1 = view.rows.filter((row) => row.legalEntityId === 'le1');
    expect(le1.map((row) => [row.kind, row.sourceId])).toEqual([
      ['SIGNUP', r.id],
      ['OFFER', s.id],
    ]);
    expect(le1.every((row) => row.mail?.status === 'PENDING')).toBe(true);
    expect(view).toMatchObject({ mailConfigured: false, pending: 2 });
  });

  it('«Надіслати ще раз»: новий лист, попередній SENT лишається в історії, запис у журналі', async () => {
    const s = signed();
    await service.deliver((await queued(s))!);
    const row = await service.resend('OFFER', s.id, VENDOR as AuthUser);
    expect(row).toMatchObject({ kind: 'OFFER', sourceId: s.id });
    expect(outbox().rows).toHaveLength(2);
    expect(outbox().rows.map((r) => r.status)).toEqual(['SENT', 'SENT']);
    expect(outbox().rows[1].requestedById).toBe(VENDOR.id);
    expect(row.mail).toMatchObject({ status: 'SENT' });
    const audit = w.db.getRepository<AuditLog>(AuditLog).rows;
    expect(audit.at(-1)).toMatchObject({
      entity: 'offer-signature',
      entityId: s.id,
      action: 'SEND',
      userId: VENDOR.id,
    });
  });

  it('«Надіслати ще раз», коли лист ще чекає, — пробує його, а не додає другий', async () => {
    const s = signed();
    await queued(s);
    mail.configured = false;
    await service.resend('OFFER', s.id, VENDOR as AuthUser);
    expect(outbox().rows).toHaveLength(1);
  });

  it('непідписану оферту не надіслати й не завантажити', async () => {
    const s = signed();
    s.status = 'PENDING';
    await expect(service.resend('OFFER', s.id, VENDOR as AuthUser)).rejects.toThrow('ще не підписано');
    await expect(service.download('OFFER', s.id, VENDOR as AuthUser)).rejects.toThrow('ще не підписано');
    await expect(service.download('OFFER', 'a0000000-0000-4000-8000-00000000ffff', ADMIN)).rejects.toThrow(
      'не знайдено',
    );
  });

  it('«Завантажити договір»: zip з документом і підписом байт у байт, запис у журналі', async () => {
    const s = signed();
    const { buffer, filename } = await service.download('OFFER', s.id, VENDOR as AuthUser);
    expect(filename).toBe('oferta-12345678-2026-11.zip');
    const zip = await JSZip.loadAsync(buffer);
    expect((await zip.file('oferta-12345678-2026-11.txt')!.async('nodebuffer')).equals(DOCUMENT)).toBe(true);
    expect((await zip.file('oferta-12345678-2026-11.txt.p7s')!.async('nodebuffer')).equals(P7S)).toBe(true);
    expect(w.db.getRepository<AuditLog>(AuditLog).rows.at(-1)).toMatchObject({ action: 'EXPORT', entityId: s.id });
  });

  it('доступ: завантажити й надіслати ще раз може лише постачальник і головний адміністратор', () => {
    expect(Reflect.getMetadata(ROLES, VendorBillingController)).toEqual(['VENDOR', 'ADMIN']);
    const proto = VendorBillingController.prototype as unknown as Record<string, object>;
    for (const m of ['contracts', 'downloadContract', 'resendContract']) {
      // no method-level @Roles that would widen the class-level one
      expect(Reflect.getMetadata(ROLES, proto[m])).toBeUndefined();
    }
  });
});

describe('ContractMailService: every kind of signed document', () => {
  it('enqueue is idempotent per (kind, sourceId); the same id under another kind is another letter', async () => {
    const s = signed();
    approvedSignup(s.id);
    expect(await queued(s)).toBeTruthy();
    expect(await queued(s)).toBeNull();
    expect(await service.enqueue('SIGNUP', s.id)).toBeTruthy();
    expect(await service.enqueue('SIGNUP', s.id)).toBeNull();
    expect(outbox().rows.map((r) => [r.kind, r.sourceId, r.legalEntityId])).toEqual([
      ['OFFER', s.id, 'le1'],
      ['SIGNUP', s.id, 'le1'],
    ]);
  });

  it('SIGNUP attachments are the stored statement.pdf and .p7s byte for byte', async () => {
    const r = approvedSignup();
    const id = (await service.enqueue('SIGNUP', r.id))!;
    expect(await service.deliver(id)).toBe('SENT');
    const [, subject, , attachments] = mail.send.mock.calls[0] as [string[], string, string, MailAttachment[]];
    expect(subject).toBe('Заява про реєстрацію: ТОВ «Вигадана компанія», ЄДРПОУ 12345678');
    expect(attachments.map((a) => [a.filename, a.contentType])).toEqual([
      ['zayava-reiestratsiia-12345678.pdf', 'application/pdf'],
      ['zayava-reiestratsiia-12345678.pdf.p7s', 'application/pkcs7-signature'],
    ]);
    expect(attachments[0].content.equals(DOCUMENT)).toBe(true);
    expect(attachments[1].content.equals(P7S)).toBe(true);
  });

  it('SIGNUP legacy .txt keeps its names and type', async () => {
    const r = approvedSignup(undefined, '.txt');
    await service.deliver((await service.enqueue('SIGNUP', r.id))!);
    const [, , , attachments] = mail.send.mock.calls[0] as [string[], string, string, MailAttachment[]];
    expect(attachments.map((a) => [a.filename, a.contentType])).toEqual([
      ['zayava-reiestratsiia-12345678.txt', 'text/plain; charset=utf-8'],
      ['zayava-reiestratsiia-12345678.txt.p7s', 'application/pkcs7-signature'],
    ]);
  });

  it('the body: type, short name, code, signer, level, Kyiv time, document id — nothing else', async () => {
    const r = approvedSignup();
    await service.deliver((await service.enqueue('SIGNUP', r.id))!);
    const [, , text] = mail.send.mock.calls[0] as [string[], string, string];
    expect(text).toContain('заяву про реєстрацію');
    expect(text).toContain('ТОВ «Вигадана компанія»');
    expect(text).toContain('ЄДРПОУ: 12345678');
    expect(text).toContain('Вигаданий Директор Тестович');
    expect(text).toContain('Рівень підпису:');
    expect(text).toContain('15.12.2026, 14:05 (за Києвом)');
    expect(text).toContain(`Номер документа: ${r.id}`);
    expect(text).not.toContain('12******90');
    expect(text).not.toContain('head@example.com');
    expect(text).not.toMatch(/коментар|опис:|чек-?ліст|checklist|РНОКПП|ДРФО/i);
    expect(text).not.toContain('Відповідальна Тестова');
  });

  it('an unapproved sign-up is never queued nor resent', async () => {
    const r = approvedSignup();
    signups().rows[0].status = 'REJECTED';
    await expect(service.enqueue('SIGNUP', r.id)).rejects.toThrow();
    await expect(service.resend('SIGNUP', r.id, VENDOR as AuthUser)).rejects.toThrow('ще не підписано');
    expect(outbox().rows).toHaveLength(0);
  });

  it('a mail failure on the last attempt: FAILED, short error; deliverSoon never throws', async () => {
    const r = approvedSignup();
    const id = (await service.enqueue('SIGNUP', r.id))!;
    outbox().rows[0].attempts = CONTRACT_MAIL_MAX_ATTEMPTS - 1;
    mail.send.mockImplementation(async (to: string[]) => {
      if (to.includes('security@example.com')) return true;
      throw Object.assign(new Error('down'), { code: 'ECONNECTION' });
    });
    await expect(service.deliverSoon(id)).resolves.toBeUndefined();
    expect(outbox().rows[0]).toMatchObject({ status: 'FAILED', lastError: 'Error · ECONNECTION' });
  });

  it('«Надіслати ще раз» and «Завантажити» of a sign-up statement', async () => {
    const r = approvedSignup();
    await service.resend('SIGNUP', r.id, VENDOR as AuthUser);
    expect(outbox().rows[0]).toMatchObject({ kind: 'SIGNUP', sourceId: r.id, requestedById: VENDOR.id });
    const { buffer, filename } = await service.download('SIGNUP', r.id, VENDOR as AuthUser);
    expect(filename).toBe('zayava-reiestratsiia-12345678.zip');
    const zip = await JSZip.loadAsync(buffer);
    expect((await zip.file('zayava-reiestratsiia-12345678.pdf.p7s')!.async('nodebuffer')).equals(P7S)).toBe(true);
  });
});

describe('ContractMailService: a document that is gone', () => {
  it('a letter whose document was deleted (the legal entity removed) is closed without a security alert', async () => {
    const s = signed();
    await queued(s);
    signatures().rows.splice(0); // the legal entity and its signatures were deleted
    mail.send.mockResolvedValue(true);
    await service.run();
    await service.run();
    expect(outbox().rows[0]).toMatchObject({ status: 'FAILED', lastError: 'Документ видалено' });
    expect(outbox().rows[0].alertedAt).toBeInstanceOf(Date);
    expect(mail.send).not.toHaveBeenCalled();
  });
});

describe('ContractMailService: the service contract', () => {
  it('a SIGNED service contract is a CONTRACT row of «Підписані документи»; a DRAFT is not', async () => {
    const contracts = w.db.getRepository<ServiceContract>(ServiceContract);
    const base = {
      legalEntityId: 'le1',
      date: '2026-12-18',
      documentSha256: 'x',
      customerSignerName: 'Вигаданий Директор Тестович',
      vendorSignerName: 'Вигаданий Постачальник Петрович',
    };
    contracts.seed({
      ...base,
      id: 'd0000000-0000-4000-8000-000000000001',
      number: '12/2026',
      status: 'SIGNED',
      documentKey: 'contracts/le1/d1.pdf',
      customerSignatureKey: 'contracts/le1/d1.customer.p7s',
      vendorSignatureKey: 'contracts/le1/d1.vendor.p7s',
      signedAt: new Date('2026-12-18T10:00:00Z'),
    } as never);
    contracts.seed({
      ...base,
      id: 'd0000000-0000-4000-8000-000000000002',
      number: '13/2026',
      status: 'DRAFT',
      documentKey: 'contracts/le1/d2.pdf',
    } as never);
    const rows = (await service.view()).rows.filter((r) => r.legalEntityId === 'le1');
    expect(rows.map((r) => [r.kind, r.sourceId, r.label])).toEqual([
      ['OFFER', null, ''],
      ['CONTRACT', 'd0000000-0000-4000-8000-000000000001', '12/2026'],
    ]);
    expect(rows[1].signerName).toBe('Вигаданий Директор Тестович · Вигаданий Постачальник Петрович');
  });
});

describe('VendorBillingController: contracts by kind', () => {
  it('download and resend take the kind and the id from the route', async () => {
    const r = approvedSignup();
    // only the route handlers are under test: a bare instance carrying the real service
    const controller = Object.create(VendorBillingController.prototype) as VendorBillingController;
    Object.assign(controller, { contractMail: service });
    const row = await controller.resendContract('SIGNUP', r.id, VENDOR as AuthUser);
    expect(row).toMatchObject({ kind: 'SIGNUP', sourceId: r.id });
    const file = await controller.downloadContract('SIGNUP', r.id, VENDOR as AuthUser);
    expect(file.getHeaders().disposition).toContain('zayava-reiestratsiia-12345678.zip');
  });
});
