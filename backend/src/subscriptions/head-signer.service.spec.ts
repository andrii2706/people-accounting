import { describe, expect, it } from 'vitest';
import { wire } from '../../test/wiring.js';
import type { KepSigner } from '../shared/interfaces/kep.interface.js';
import { HeadSignerService } from './head-signer.service.js';

/** The card keeps the head in the signature form «Ім'я ПРІЗВИЩЕ». */
const ENTITY = { edrpou: '12345678', headName: 'Директор ВИГАДАНИЙ' };
const signer = (fullName: string, edrpou = ''): KepSigner =>
  ({ fullName, edrpou, drfoMasked: '', issuer: '', serial: '', signedAt: null }) as KepSigner;

function heads() {
  const service = new HeadSignerService(wire().legalEntities);
  const env = (service as unknown as { env: object }).env;
  (service as unknown as { env: object }).env = { ...env, companyRegistryUrl: '' };
  return service;
}

describe('HeadSignerService.assertHead', () => {
  it('the head per the legal entity card passes', async () => {
    await expect(heads().assertHead(ENTITY, signer('ВИГАДАНИЙ ДИРЕКТОР ТЕСТОВИЧ'), 'Договір')).resolves.toBeUndefined();
  });

  it('someone else is refused, the message names what is signed', async () => {
    await expect(heads().assertHead(ENTITY, signer('Інша Особа'), 'Договір')).rejects.toThrow(
      'Договір підписує керівник своїм КЕП.',
    );
    await expect(heads().assertHead(ENTITY, signer('Інша Особа'), 'Оферту')).rejects.toThrow(
      'Оферту підписує керівник своїм КЕП.',
    );
  });

  it('a key of another organization is refused', async () => {
    await expect(
      heads().assertHead(ENTITY, signer('Вигаданий Директор Тестович', '99999999'), 'Договір'),
    ).rejects.toThrow('Ключ належить іншій організації (код 99999999)');
  });
});
