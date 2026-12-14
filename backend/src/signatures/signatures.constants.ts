import { DSTU_ERRORS } from '../kep/kep.constants.js';
import type { KepReason } from '../shared/interfaces/kep.interface.js';
import type { SignatureVerification } from '../shared/interfaces/signature.interface.js';

/** Strength of a signature check — the best one is kept. */
export const VERIFICATION_RANK: Record<SignatureVerification, number> = { UNVERIFIED: 0, DIGEST_MATCH: 1, VALID: 2 };

/** A .p7s in base64 (~700 KB) — the same bound for letters, the sign-up and the offer. */
export const MAX_SIGNATURE_BASE64 = 1_000_000;

/** Why the full KEP check of a letter signature is not «Підпис дійсний» — worded for a letter, shown as is. */
export const LETTER_KEP_NOTES: Record<KepReason, string> = {
  notConfigured:
    'Повну перевірку КЕП (ланцюжок до кваліфікованого надавача, статус сертифіката) на сервері не налаштовано — перевірте підпис на czo.gov.ua',
  basic: 'Сервер працює в режимі розробки: ланцюжок до кваліфікованого надавача і статус сертифіката не перевіряються',
  unsupported:
    'Ланцюжок і статус сертифіката сервер перевіряє для ключів ДСТУ 4145; цей підпис (ECDSA/RSA або інший алгоритм) перевірте на czo.gov.ua',
  oneSigner:
    'У файлі кілька підписів — повну перевірку КЕП сервер робить для файлу з одним підписом; перевірте його на czo.gov.ua',
  notSigned: DSTU_ERRORS.notSigned,
  noCert: DSTU_ERRORS.noCert,
  otherDocument: 'Підписано інший документ — підпишіть саме файл для підпису, завантажений зі сторінки цього листа',
  badSignature: 'Підпис не відповідає документу — підпишіть саме файл для підпису цього листа без змін',
  notQualified: DSTU_ERRORS.notQualified,
  revoked: 'Сертифікат підписувача відкликано або заблоковано — потрібен підпис чинним ключем',
  ocspUnavailable: 'Надавач не відповів на запит про статус сертифіката (OCSP) — перевірте ще раз пізніше',
  noCaList: 'Перелік кваліфікованих надавачів (ЦЗО) зараз недоступний — перевірте ще раз пізніше',
};
