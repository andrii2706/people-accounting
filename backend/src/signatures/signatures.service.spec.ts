import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN } from '../../test/fixtures.js';
import { FakeDb } from '../../test/fake-db.js';
import { AuditService } from '../audit/audit.service.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import type { KepVerifierService } from '../kep/kep-verifier.service.js';
import { LetterSignature } from '../letters/entities/letter-signature.entity.js';
import { LetterSignatureCheck } from '../letters/entities/letter-signature-check.entity.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import type { LettersService } from '../letters/letters.service.js';
import type { UploadGuardService } from '../security/upload-guard.service.js';
import type { KepInspection } from '../shared/interfaces/kep.interface.js';
import type { StorageService } from '../storage/storage.service.js';
import { LETTER_KEP_NOTES } from './signatures.constants.js';
import { DSTU_CHECK_ELSEWHERE_NOTE } from './utils/cms.utils.js';
import { SignaturesService } from './signatures.service.js';

let db: FakeDb;
let files: Map<string, Buffer>;
let letters: { document: ReturnType<typeof vi.fn>; frozenDocument: ReturnType<typeof vi.fn> };
let kep: { inspect: ReturnType<typeof vi.fn> };
let service: SignaturesService;
const repo = () => db.getRepository<OutgoingLetter>(OutgoingLetter);

beforeEach(() => {
  db = new FakeDb();
  files = new Map();
  repo().seed({
    id: 'l1',
    year: 2026,
    sequence: 1,
    number: 'ВО-1',
    date: '2026-11-24',
    type: 'CHANGE_NOTICE',
    status: 'DRAFT',
    params: {},
  } as never);
  repo().qb({ getOne: () => repo().rows[0] });
  letters = {
    document: vi.fn(async () => ({ buffer: Buffer.from('docx-bytes'), filename: 'Повідомлення ВО-1 Вигаданий.docx' })),
    frozenDocument: vi.fn(),
  };
  const storage = {
    exists: async (k: string) => files.has(k),
    put: async (k: string, b: Buffer) => void files.set(k, b),
    get: async (k: string) => files.get(k)!,
  } as unknown as StorageService;
  kep = { inspect: vi.fn(async () => inspection('VALID')) };
  service = new SignaturesService(
    repo() as never,
    db.getRepository(LetterSignature) as never,
    db.getRepository(LetterSignatureCheck) as never,
    db.dataSource as never,
    letters as unknown as LettersService,
    storage,
    new AuditService(db.getRepository(AuditLog) as never),
    { assertSafe: vi.fn() } as unknown as UploadGuardService,
    kep as unknown as KepVerifierService,
  );
});

describe('SignaturesService: фіксація документа для підпису', () => {
  it('freeze: файл збережено один раз, SHA-256 у листі, журнал; вдруге — той самий стан', async () => {
    const state = await service.freeze('l1', ADMIN);
    expect(state.frozen).toBe(true);
    expect(state.documentSha256).toHaveLength(64);
    expect([...files.keys()]).toEqual([expect.stringMatching(/^letters\/2026\/l1\/document-[0-9a-f]{16}\.docx$/)]);
    expect(db.getRepository(AuditLog).rows).toHaveLength(1);
    await service.freeze('l1', ADMIN);
    expect(letters.document).toHaveBeenCalledTimes(1);
  });

  it('unfreeze: лише без підписів і не надісланий', async () => {
    await service.freeze('l1', ADMIN);
    db.getRepository(LetterSignature).seed({
      letterId: 'l1',
      fileKey: 'k',
      documentSha256: 'x',
      fileSha256: 'y',
    } as never);
    await expect(service.unfreeze('l1', ADMIN)).rejects.toThrow('уже підписано');
    db.getRepository(LetterSignature).rows.length = 0;
    const state = await service.unfreeze('l1', ADMIN);
    expect(state.frozen).toBe(false);
    expect((await service.unfreeze('l1', ADMIN)).frozen).toBe(false);
    await service.freeze('l1', ADMIN);
    repo().rows[0].status = 'SENT';
    await expect(service.unfreeze('l1', ADMIN)).rejects.toThrow('уже надіслано');
  });

  it('стан без ключів файлів; невідомий лист — «не знайдено»; налаштування віджета', async () => {
    db.getRepository(LetterSignature).seed({
      letterId: 'l1',
      fileKey: 'secret-key',
      documentSha256: 'x',
      fileSha256: 'y',
      signerName: 'Вигаданий',
    } as never);
    const state = await service.state('l1');
    expect(state.signatures[0]).not.toHaveProperty('fileKey');
    await expect(service.state('nope')).rejects.toThrow('Лист не знайдено');
    expect(service.config().widget).toHaveProperty('enabled');
  });

  it('add: порожній файл підпису — помилка', async () => {
    letters.frozenDocument.mockResolvedValue({ letter: repo().rows[0], buffer: Buffer.from('doc') });
    await expect(service.add('l1', '', 'FILE' as never, ADMIN)).rejects.toThrow('Порожній файл підпису');
  });
});

// The test signature published by ЦЗО (fictional person, DSTU 4145); the signed text «Test\r\n» is inside.
const SIGNATURE = readFileSync(new URL('../kep/fixtures/test-gost-czo.p7s', import.meta.url));
const SIGNED_TEXT = Buffer.from('Test\r\n');
const OCSP_TIME = new Date('2026-12-14T09:00:00Z');

/** What KepVerifierService.inspect reports (its own spec checks it with jkurwa on the same file). */
function inspection(status: KepInspection['status'], patch: Partial<KepInspection> = {}): KepInspection {
  const chained = status === 'VALID' || patch.reason === 'revoked' || patch.reason === 'ocspUnavailable';
  return {
    status,
    level: chained ? 'QUALIFIED' : null,
    signer: chained
      ? {
          fullName: 'ТЕСТ Тестовий Тест Тестович',
          edrpou: '',
          drfoMasked: '••••••0000',
          issuer: 'Тестовий ЦЗО',
          serial: 'AB12',
          signedAt: null,
        }
      : null,
    chainOk: chained ? true : null,
    ocsp: status === 'VALID' ? { status: 'GOOD', at: OCSP_TIME } : null,
    reason: null,
    checkedAt: new Date(),
    ...patch,
  };
}

describe('SignaturesService: повна перевірка КЕП підпису листа (як у реєстрації та оферті)', () => {
  const sigs = () => db.getRepository(LetterSignature).rows;
  const checks = () => db.getRepository(LetterSignatureCheck).rows;
  const audit = () => db.getRepository(AuditLog).rows;

  beforeEach(() => {
    letters.frozenDocument.mockResolvedValue({
      letter: { ...repo().rows[0], documentSha256: 'd'.repeat(64) },
      buffer: SIGNED_TEXT,
      filename: 'лист.docx',
    });
  });

  it('ланцюжок і OCSP «good» — підпис збережено з перевіркою VALID: підписувач, надавач, час статусу', async () => {
    const result = await service.add('l1', SIGNATURE.toString('base64'), 'UPLOAD', ADMIN);
    expect(kep.inspect).toHaveBeenCalledWith(SIGNED_TEXT, expect.any(Buffer));
    expect(result.check).toMatchObject({
      status: 'VALID',
      level: 'QUALIFIED',
      signerName: 'ТЕСТ Тестовий Тест Тестович',
      provider: 'Тестовий ЦЗО',
      chainOk: true,
      ocspStatus: 'GOOD',
      ocspAt: OCSP_TIME,
      note: null,
    });
    expect(result).not.toHaveProperty('fileKey');
    // ДСТУ 4145 перевірено повністю — порада «перевірте на czo.gov.ua» зайва
    expect(result.signers[0].notes).not.toContain(DSTU_CHECK_ELSEWHERE_NOTE);
    expect(checks()).toHaveLength(1);
    expect(checks()[0]).toMatchObject({ signatureId: sigs()[0].id, letterId: 'l1', checkedById: ADMIN.id });
    expect(audit().at(-1)?.diff).toMatchObject({ kepCheck: [null, 'VALID'] });
    const state = await service.state('l1');
    expect(state.signatures[0].check?.status).toBe('VALID');
  });

  it('ланцюжок не до кваліфікованого надавача — відмова, нічого не збережено', async () => {
    kep.inspect.mockResolvedValueOnce(inspection('INVALID', { reason: 'notQualified', chainOk: false }));
    await expect(service.add('l1', SIGNATURE.toString('base64'), 'UPLOAD', ADMIN)).rejects.toThrow(
      LETTER_KEP_NOTES.notQualified,
    );
    expect(sigs()).toHaveLength(0);
    expect(checks()).toHaveLength(0);
    expect(files.size).toBe(0);
  });

  it('сертифікат відкликано (OCSP) — відмова', async () => {
    kep.inspect.mockResolvedValueOnce(
      inspection('INVALID', { reason: 'revoked', ocsp: { status: 'REVOKED', at: OCSP_TIME } }),
    );
    await expect(service.add('l1', SIGNATURE.toString('base64'), 'WIDGET', ADMIN)).rejects.toThrow(
      LETTER_KEP_NOTES.revoked,
    );
    expect(sigs()).toHaveLength(0);
  });

  it('OCSP не відповідає — підпис збережено як «не вдалося перевірити статус» з поясненням', async () => {
    kep.inspect.mockResolvedValueOnce(
      inspection('UNKNOWN', { reason: 'ocspUnavailable', ocsp: { status: 'UNAVAILABLE', at: null } }),
    );
    const result = await service.add('l1', SIGNATURE.toString('base64'), 'UPLOAD', ADMIN);
    expect(result.check).toMatchObject({
      status: 'UNKNOWN',
      chainOk: true,
      ocspStatus: 'UNAVAILABLE',
      ocspAt: null,
      note: LETTER_KEP_NOTES.ocspUnavailable,
    });
    expect(result.signers[0].notes).toContain(DSTU_CHECK_ELSEWHERE_NOTE);
    expect(sigs()).toHaveLength(1);
  });

  it('підпис під інший документ — відмова ще до перевірки КЕП', async () => {
    letters.frozenDocument.mockResolvedValueOnce({
      letter: { ...repo().rows[0], documentSha256: 'd'.repeat(64) },
      buffer: Buffer.from('Інший лист'),
    });
    await expect(service.add('l1', SIGNATURE.toString('base64'), 'UPLOAD', ADMIN)).rejects.toThrow('інший документ');
    expect(kep.inspect).not.toHaveBeenCalled();
    expect(sigs()).toHaveLength(0);
  });

  it('«Перевірити ще раз»: новий запис перевірки, підпис і попередня перевірка не змінюються, журнал', async () => {
    kep.inspect.mockResolvedValueOnce(
      inspection('UNKNOWN', { reason: 'ocspUnavailable', ocsp: { status: 'UNAVAILABLE', at: null } }),
    );
    const { id } = await service.add('l1', SIGNATURE.toString('base64'), 'UPLOAD', ADMIN);
    const view = await service.recheck('l1', id, ADMIN);
    expect(view).toMatchObject({ status: 'VALID', ocspStatus: 'GOOD' });
    expect(kep.inspect).toHaveBeenLastCalledWith(SIGNED_TEXT, files.get(sigs()[0].fileKey));
    expect(checks().map((c) => c.status)).toEqual(['UNKNOWN', 'VALID']);
    expect(audit().at(-1)).toMatchObject({ action: 'UPDATE', diff: { kepCheck: ['UNKNOWN', 'VALID'] } });
    expect((await service.state('l1')).signatures[0].check?.status).toBe('VALID');
    await expect(service.recheck('l1', 'nope', ADMIN)).rejects.toThrow('Підпис не знайдено');
  });

  it('підпис, доданий до повної перевірки, — без перевірки (null); перевірка ще раз її додає', async () => {
    db.getRepository(LetterSignature).seed({ id: 's-old', letterId: 'l1', fileKey: 'k-old', fileSha256: 'y' } as never);
    files.set('k-old', SIGNATURE);
    expect((await service.state('l1')).signatures[0].check).toBeNull();
    await service.recheck('l1', 's-old', ADMIN);
    expect(audit().at(-1)?.diff).toMatchObject({ kepCheck: [null, 'VALID'] });
    expect((await service.state('l1')).signatures[0].check?.status).toBe('VALID');
  });
});
