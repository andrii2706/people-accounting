import { readFileSync } from 'node:fs';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { Box, type JkOcspResult } from 'jkurwa';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';
import { DstuVerifier, KepRefusal } from './dstu-verifier.js';
import { KepVerifierService } from './kep-verifier.service.js';

// The test signature and the test CA list published by ЦЗО (the person is fictional); the signed text is inside.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const SIGNED_TEXT = Buffer.from('Test\r\n');
const SIGNATURE = fixture('test-gost-czo.p7s');
const CA_URL = 'https://czo.test/CACertificates.p7b';
const OCSP_TIME = new Date('2026-12-14T09:00:00Z');

/** The service in the mode `kind`; with jkurwa over the CA list `caList` (null — czo.gov.ua and the copy are down). */
function service(kind: '' | 'basic' | 'dstu', caList: Buffer | null = fixture('CZO-CA-LIST.p7s')) {
  const fetchFn = (async (url: string | URL | Request) => {
    if (caList && String(url) === CA_URL) return new Response(new Uint8Array(caList));
    throw new Error('offline');
  }) as typeof fetch;
  const kep = new KepVerifierService();
  // loadEnv() is cached for the process — the mode and jkurwa over the test list are set on the instance
  Object.assign(kep, {
    env: { ...loadEnv(), kepVerifier: kind },
    dstu: new DstuVerifier({ caUrl: CA_URL, caFile: 'nowhere.p7b', ocsp: 'strict' }, fetchFn),
  });
  return kep;
}

const dstuOf = (kep: KepVerifierService) => (kep as unknown as { dstu: DstuVerifier }).dstu;

/** The provider's OCSP answer; jkurwa checks the signature and the chain for real. */
function answerOcsp(answer: JkOcspResult) {
  const unwrap = Box.prototype.unwrap;
  vi.spyOn(Box.prototype, 'unwrap').mockImplementation(async function (this: Box, ...args) {
    const result = await unwrap.apply(this, args);
    const last = result.pipe.at(-1);
    if (args[2]?.ocsp && last) last.ocsp = [answer];
    return result;
  });
}

describe('KepVerifierService.inspect — повна перевірка підпису, що зберігається (листи)', () => {
  beforeAll(() => Logger.overrideLogger(false));
  afterAll(() => Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']));
  afterEach(() => vi.restoreAllMocks());

  it('ланцюжок до кваліфікованого надавача і OCSP «good» — VALID з підписувачем, надавачем, часом статусу', async () => {
    answerOcsp({ requestOk: true, statusOk: true, time: OCSP_TIME });
    const r = await service('dstu').inspect(SIGNED_TEXT, SIGNATURE);
    expect(r).toMatchObject({
      status: 'VALID',
      level: 'QUALIFIED',
      chainOk: true,
      ocsp: { status: 'GOOD', at: OCSP_TIME },
      reason: null,
      signer: { fullName: 'ТЕСТ Тестовий Тест Тестович' },
    });
    expect(r.signer?.issuer).toContain('ЦЗО');
    expect(r.checkedAt).toBeInstanceOf(Date);
  });

  it('ланцюжок не будується (надавача немає в переліку ЦЗО) — INVALID, chainOk false', async () => {
    const r = await service('dstu', fixture('CAList.cer')).inspect(SIGNED_TEXT, SIGNATURE);
    expect(r).toMatchObject({ status: 'INVALID', reason: 'notQualified', chainOk: false, ocsp: null, signer: null });
  });

  it('сертифікат відкликано — INVALID, ланцюжок при цьому в порядку', async () => {
    answerOcsp({ requestOk: true, statusOk: false, time: OCSP_TIME });
    const r = await service('dstu').inspect(SIGNED_TEXT, SIGNATURE);
    expect(r).toMatchObject({ status: 'INVALID', reason: 'revoked', chainOk: true, ocsp: { status: 'REVOKED' } });
  });

  it('OCSP не відповідає — UNKNOWN («не вдалося перевірити статус»), а не INVALID', async () => {
    const r = await service('dstu').inspect(SIGNED_TEXT, SIGNATURE);
    expect(r).toMatchObject({
      status: 'UNKNOWN',
      reason: 'ocspUnavailable',
      chainOk: true,
      ocsp: { status: 'UNAVAILABLE', at: null },
    });
  });

  it('перелік ЦЗО недоступний — UNKNOWN, ланцюжок не перевірено', async () => {
    const r = await service('dstu', null).inspect(SIGNED_TEXT, SIGNATURE);
    expect(r).toMatchObject({ status: 'UNKNOWN', reason: 'noCaList', chainOk: null });
  });

  it('підписано інший документ — INVALID', async () => {
    const r = await service('dstu').inspect(Buffer.from('Інший лист'), SIGNATURE);
    expect(r).toMatchObject({ status: 'INVALID', reason: 'otherDocument' });
  });

  it('ECDSA/RSA і кілька підписів — NOT_CHECKED з причиною; інші збої — не ковтаються', async () => {
    const kep = service('dstu');
    const check = vi.spyOn(dstuOf(kep), 'check');
    check.mockRejectedValueOnce(new KepRefusal('unsupported'));
    expect(await kep.inspect(SIGNED_TEXT, SIGNATURE)).toMatchObject({ status: 'NOT_CHECKED', reason: 'unsupported' });
    check.mockRejectedValueOnce(new KepRefusal('oneSigner'));
    expect((await kep.inspect(SIGNED_TEXT, SIGNATURE)).reason).toBe('oneSigner');
    check.mockRejectedValueOnce(new ServiceUnavailableException());
    expect((await kep.inspect(SIGNED_TEXT, SIGNATURE)).status).toBe('UNKNOWN');
    check.mockRejectedValueOnce(new Error('bug'));
    await expect(kep.inspect(SIGNED_TEXT, SIGNATURE)).rejects.toThrow('bug');
  });

  it('без KEP_VERIFIER і в режимі basic — NOT_CHECKED, jkurwa не викликається', async () => {
    const off = service('');
    const check = vi.spyOn(dstuOf(off), 'check');
    expect(await off.inspect(SIGNED_TEXT, SIGNATURE)).toMatchObject({
      status: 'NOT_CHECKED',
      reason: 'notConfigured',
      level: null,
    });
    expect((await service('basic').inspect(SIGNED_TEXT, SIGNATURE)).reason).toBe('basic');
    expect(check).not.toHaveBeenCalled();
  });
});
