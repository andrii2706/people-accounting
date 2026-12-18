import type { SellerDetails } from '../../src/shared/interfaces/subscription.interface.js';

/** The codes of the fake ЄДР (scripts/fake-edr/server.mjs) — fictitious, the e2e owns everything filed under them. */
export const E2E_CODES = {
  head: '40000011',
  headSecond: '40000022',
  otherHead: '40000033',
  terminated: '40000044',
  registryDown: '40000066',
  other: '40000077',
  notInRegistry: '40000099',
} as const;

export const E2E_ALL_CODES: string[] = Object.values(E2E_CODES);

/** Only these accounts are ever created or deleted by the e2e. */
export const E2E_EMAIL_DOMAIN = 'example.test';
export const e2eEmail = (runId: string, tag: string) => `e2e+${runId}-${tag}@${E2E_EMAIL_DOMAIN}`;

export const FAKE_EDR_PORT = 3499;
export const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

/** The offer edition the documents must state. */
export const E2E_TERMS_VERSION = '2026-11-12';

export const STATEMENT_MARKER = 'ЗАЯВА';
export const OFFER_ACCEPTANCE_MARKER = 'ЗАЯВА ПРО ПРИЙНЯТТЯ (АКЦЕПТ)';
export const SIGNUP_APPROVED_TEXT = 'Підпис керівника підтверджено';
export const REGISTRY_DOWN_TEXT = 'ЄДР зараз не відповідає';
export const EMAIL_TAKEN_TEXT = 'Цей email уже використовується';

/** Words the letter with a signed contract must never carry (internal notes, not for the client). */
export const CONTRACT_LETTER_FORBIDDEN = /коментар|опис:|чек-?ліст|checklist|todo/i;

/**
 * A fictitious seller for the run when the local vendor settings are empty (an invoice needs them); the row is put
 * back as it was at the end.
 */
export const E2E_SELLER: SellerDetails = {
  name: 'ТОВ «ТЕСТОВИЙ ПРОДАВЕЦЬ» (e2e)',
  code: '40000000',
  ipn: '',
  address: '01001, м. Київ, вул. Тестова, буд. 2',
  iban: 'UA213223130000026007233566001',
  bank: 'ТЕСТОВИЙ БАНК',
  phone: '',
  email: '',
  taxNote: '',
  vatPayer: false,
  signerName: 'Тест ПРОДАВЕЦЬ',
  signerPosition: 'Директор',
};
export const E2E_MONTHLY_PRICE = 100;
export const E2E_YEARLY_PRICE = 1000;

/** DOCX is a ZIP: «PK». */
export const ZIP_MAGIC = 'PK';

/** The sign-up statement and the offer acceptance are PDF. */
export const PDF_MAGIC = '%PDF-';
