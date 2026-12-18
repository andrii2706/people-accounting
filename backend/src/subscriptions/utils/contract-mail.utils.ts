import { P7S_MIME } from '../../common/constants/mime.constants.js';
import { PATTERN } from '../../military/employee-rules.js';
import type { KepLevel } from '../../shared/interfaces/kep.interface.js';
import type { MailAttachment } from '../../shared/interfaces/mail.interface.js';
import type { ContractMailKind } from '../../shared/interfaces/subscription.interface.js';
import {
  CONTRACT_MAIL_MAX_ADDRESSES,
  CONTRACT_MAIL_SUBJECTS,
  CONTRACT_MAIL_TITLES,
  KEP_LEVEL_LABELS,
} from '../subscriptions.constants.js';

/** What the letter about a signed document says — no РНОКПП (not even masked), no employee data. */
export interface ContractLetterInput {
  kind: ContractMailKind;
  legalEntityId: string;
  entityName: string;
  edrpou: string;
  /** OFFER: the version · SIGNUP: '' · CONTRACT: the contract number. */
  label: string;
  signedAt: Date;
  signerName: string;
  signerIssuer: string;
  kepLevel: KepLevel | null;
  appUrl: string;
  /** The id of the signed document (the offer signature, the sign-up request, the service contract). */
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
 * The file names of a signed document and its signature(s), one scheme per kind, ASCII-safe; the extension is the
 * stored document's (`.pdf`; `.txt` for one signed before PDF):
 * SIGNUP `zayava-reiestratsiia-<ЄДРПОУ>`, OFFER `oferta-<ЄДРПОУ>-<version>`, CONTRACT `dohovir-<number>-<ЄДРПОУ>`
 * with the customer's (`-zamovnyk.p7s`) and the vendor's (`-vykonavets.p7s`) signatures.
 */
export function contractFileNames(
  kind: ContractMailKind,
  input: { edrpou: string; label: string; ext: '.pdf' | '.txt' },
): { base: string; document: string; signatures: string[] } {
  const raw =
    kind === 'SIGNUP'
      ? `zayava-reiestratsiia-${input.edrpou}`
      : kind === 'OFFER'
        ? `oferta-${input.edrpou}-${input.label}`
        : `dohovir-${input.label}-${input.edrpou}`;
  const base = raw.replace(/[^A-Za-z0-9._-]/g, '-');
  const document = `${base}${input.ext}`;
  const signatures = kind === 'CONTRACT' ? [`${base}-zamovnyk.p7s`, `${base}-vykonavets.p7s`] : [`${document}.p7s`];
  return { base, document, signatures };
}

/** The attachments, byte for byte as stored: the document and its detached KEP signature(s). */
export function contractAttachments(
  names: ReturnType<typeof contractFileNames>,
  document: Buffer,
  signatures: Buffer[],
  mime: string,
): MailAttachment[] {
  return [
    { filename: names.document, content: document, contentType: mime },
    ...signatures.map((content, i) => ({ filename: names.signatures[i], content, contentType: P7S_MIME })),
  ];
}

export function contractLetter(input: ContractLetterInput): { subject: string; text: string } {
  const level = input.kepLevel ? KEP_LEVEL_LABELS[input.kepLevel] : 'не вказано';
  const many = input.kind === 'CONTRACT';
  return {
    subject: CONTRACT_MAIL_SUBJECTS[input.kind](input.entityName, input.edrpou, input.label),
    text: [
      CONTRACT_MAIL_TITLES[input.kind],
      '',
      `Юридична особа: ${input.entityName}`,
      `ЄДРПОУ: ${input.edrpou}`,
      ...(input.kind === 'OFFER' ? [`Редакція оферти: ${input.label}`] : []),
      ...(input.kind === 'CONTRACT' ? [`Договір № ${input.label}`] : []),
      `Підписано: ${kyivDateTime(input.signedAt)}`,
      `Номер документа: ${input.documentId}`,
      '',
      `${many ? 'Підписувачі (за сертифікатами)' : 'Підписувач (за сертифікатом)'}: ${input.signerName}`,
      `Надавач (КНЕДП): ${input.signerIssuer || 'не вказано'}`,
      `Рівень підпису: ${level}`,
      'Результат перевірки: Підпис дійсний',
      '',
      `У вкладенні — підписаний документ (${input.ext}) і ${many ? 'підписи сторін' : 'підпис до нього'} (.p7s). ` +
        'Підпис можна перевірити ще раз на',
      'https://czo.gov.ua/verify — завантажте документ і файл підпису.',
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
