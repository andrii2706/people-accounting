import { describe, expect, it } from 'vitest';
import { contractFileNames, contractLetter } from './contract-mail.utils.js';

const LETTER = {
  legalEntityId: 'le1',
  entityName: 'ТОВ «Вигадана компанія»',
  edrpou: '12345678',
  label: '12/2026',
  signedAt: new Date('2026-12-15T12:05:00Z'),
  signerName: 'Вигаданий Директор Тестович',
  signerIssuer: 'Тестовий КНЕДП',
  kepLevel: 'QUALIFIED' as const,
  appUrl: 'https://app.example.com',
  documentId: 'd0000000-0000-4000-8000-000000000001',
  ext: '.pdf' as const,
};

describe('contractFileNames — one scheme per kind, ASCII-safe', () => {
  it('SIGNUP, OFFER, CONTRACT', () => {
    expect(contractFileNames('SIGNUP', { edrpou: '12345678', label: '', ext: '.pdf' })).toEqual({
      base: 'zayava-reiestratsiia-12345678',
      document: 'zayava-reiestratsiia-12345678.pdf',
      signatures: ['zayava-reiestratsiia-12345678.pdf.p7s'],
    });
    expect(contractFileNames('OFFER', { edrpou: '12345678', label: '2026-11-12', ext: '.txt' })).toEqual({
      base: 'oferta-12345678-2026-11-12',
      document: 'oferta-12345678-2026-11-12.txt',
      signatures: ['oferta-12345678-2026-11-12.txt.p7s'],
    });
    expect(contractFileNames('CONTRACT', { edrpou: '12345678', label: '12/2026 Д', ext: '.pdf' })).toEqual({
      base: 'dohovir-12-2026---12345678',
      document: 'dohovir-12-2026---12345678.pdf',
      signatures: ['dohovir-12-2026---12345678-zamovnyk.p7s', 'dohovir-12-2026---12345678-vykonavets.p7s'],
    });
  });
});

describe('contractLetter — the subject per kind', () => {
  it.each([
    ['SIGNUP', 'Заява про реєстрацію: ТОВ «Вигадана компанія», ЄДРПОУ 12345678'],
    ['OFFER', 'Акцепт оферти: ТОВ «Вигадана компанія», ЄДРПОУ 12345678'],
    ['CONTRACT', 'Договір про надання послуг № 12/2026: ТОВ «Вигадана компанія», ЄДРПОУ 12345678'],
  ] as const)('%s', (kind, subject) => {
    const letter = contractLetter({ ...LETTER, kind });
    expect(letter.subject).toBe(subject);
    expect(letter.text).toContain(`Номер документа: ${LETTER.documentId}`);
    expect(letter.text).toContain('(.pdf)');
  });
});
