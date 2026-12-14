import type { LetterSignatureCheck } from '../interfaces/signature.interface';
import { signatureBadge } from './signature-badge.utils';

const check = (status: LetterSignatureCheck['status']): LetterSignatureCheck => ({
  status,
  level: 'QUALIFIED',
  reason: null,
  note: null,
  signerName: 'Вигаданий',
  provider: 'Тестовий надавач',
  certificateSerial: 'AB',
  chainOk: true,
  ocspStatus: 'GOOD',
  ocspAt: null,
  checkedAt: '2026-12-14T10:00:00Z',
});

describe('signatureBadge — «Підпис дійсний» лише після повної перевірки КЕП', () => {
  it('ланцюжок і OCSP пройдено — «Підпис дійсний»', () => {
    expect(signatureBadge(check('VALID'), 'DIGEST_MATCH').label).toBe('Підпис дійсний');
  });

  it('OCSP не відповів — окремий стан, не «недійсний»', () => {
    expect(signatureBadge(check('UNKNOWN'), 'VALID').label).toBe('Не вдалося перевірити статус');
    expect(signatureBadge(check('INVALID'), 'VALID').label).toBe('Підпис недійсний');
  });

  it('без повної перевірки — лише структура, навіть криптографічно цілий ECDSA не «дійсний»', () => {
    expect(signatureBadge(null, 'VALID').label).toBe('Документ збігається');
    expect(signatureBadge(check('NOT_CHECKED'), 'DIGEST_MATCH').label).toBe('Документ збігається');
    expect(signatureBadge(null, 'UNVERIFIED').label).toBe('Не перевірено');
  });
});
