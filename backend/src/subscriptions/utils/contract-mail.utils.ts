import { P7S_MIME } from '../../common/constants/mime.constants.js';
import { PATTERN } from '../../military/employee-rules.js';
import type { KepLevel } from '../../shared/interfaces/kep.interface.js';
import type { MailAttachment } from '../../shared/interfaces/mail.interface.js';
import { CONTRACT_MAIL_MAX_ADDRESSES, KEP_LEVEL_LABELS } from '../subscriptions.constants.js';

/** What the letter about a signed offer says — no РНОКПП (not even masked), no employee data. */
export interface ContractLetterInput {
  legalEntityId: string;
  entityName: string;
  edrpou: string;
  termsVersion: string;
  signedAt: Date;
  signerName: string;
  signerIssuer: string;
  kepLevel: KepLevel | null;
  appUrl: string;
  /** The id of the signed document (the offer signature). */
  documentId: string;
  /** The stored document's extension: `.pdf`, or `.txt` for one signed before PDF. */
  ext: '.pdf' | '.txt';
}

const KYIV_DATE_TIME = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** «15.12.2026, 14:05 (за Києвом)». */
export function kyivDateTime(moment: Date): string {
  return `${KYIV_DATE_TIME.format(moment)} (за Києвом)`;
}

/** «a@x.ua, B@x.ua» → unique lower-case addresses, the empty ones dropped. */
export function parseEmailList(value: string | null | undefined): string[] {
  return [
    ...new Set(
      (value ?? '')
        .split(/[,;\s]+/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/** Every address valid and no more than 5 of them (an empty list is fine: the vendor accounts get the letters). */
export function validContractsEmails(value: string): boolean {
  const list = parseEmailList(value);
  return list.length <= CONTRACT_MAIL_MAX_ADDRESSES && list.every((x) => PATTERN.email.test(x));
}

/**
 * The file names of the signed document and its signature: `oferta-<ЄДРПОУ>-<version><ext>(.p7s)` — the extension
 * of the stored document (`.pdf`; `.txt` for one signed before PDF).
 */
export function contractFileNames(edrpou: string, termsVersion: string, ext: '.pdf' | '.txt') {
  const base = `oferta-${edrpou}-${termsVersion}`.replace(/[\\/:*?"<>|\s]/g, '-');
  return { base, document: `${base}${ext}`, signature: `${base}${ext}.p7s` };
}

/** The attachments, byte for byte as stored: the document and its detached KEP signature. */
export function contractAttachments(
  names: ReturnType<typeof contractFileNames>,
  document: Buffer,
  signature: Buffer,
  mime: string,
): MailAttachment[] {
  return [
    { filename: names.document, content: document, contentType: mime },
    { filename: names.signature, content: signature, contentType: P7S_MIME },
  ];
}

export function contractLetter(input: ContractLetterInput): { subject: string; text: string } {
  const level = input.kepLevel ? KEP_LEVEL_LABELS[input.kepLevel] : 'не вказано';
  return {
    subject: `Підписано оферту: ${input.entityName}, ЄДРПОУ ${input.edrpou}`,
    text: [
      'Клієнт підписав Договір публічної оферти кваліфікованим електронним підписом керівника.',
      '',
      `Юридична особа: ${input.entityName}`,
      `ЄДРПОУ: ${input.edrpou}`,
      `Редакція оферти: ${input.termsVersion}`,
      `Підписано: ${kyivDateTime(input.signedAt)}`,
      `Номер документа: ${input.documentId}`,
      '',
      `Підписувач (за сертифікатом): ${input.signerName}`,
      `Надавач (КНЕДП): ${input.signerIssuer || 'не вказано'}`,
      `Рівень підпису: ${level}`,
      'Результат перевірки: Підпис дійсний',
      '',
      `У вкладенні — підписаний документ (${input.ext}) і підпис до нього (.p7s). Підпис можна перевірити ще раз на`,
      'https://czo.gov.ua/verify — завантажте обидва файли.',
      '',
      `Юрособа в кабінеті постачальника: ${input.appUrl}/vendor/subscriptions?entity=${input.legalEntityId}`,
    ].join('\n'),
  };
}

/**
 * The SMTP error for `lastError`: its code / response code and the class of the error, never its message
 * (a server may echo the recipients or the text back).
 */
export function shortMailError(err: unknown): string {
  const e = err as { code?: unknown; responseCode?: unknown; command?: unknown; name?: unknown };
  const parts = [
    typeof e?.name === 'string' ? e.name : 'Error',
    typeof e?.code === 'string' ? e.code : '',
    typeof e?.responseCode === 'number' ? `SMTP ${e.responseCode}` : '',
    typeof e?.command === 'string' ? e.command : '',
  ].filter(Boolean);
  return parts.join(' · ').slice(0, 200);
}
