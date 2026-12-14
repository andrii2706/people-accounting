import type {
  AccessRole,
  EntityPeople,
  EntityPerson,
  LegalEntityForm,
} from '../interfaces/legal-entity.interface';
import type { SelectOption } from '../interfaces/ui.interface';

export const EMPTY_LEGAL_ENTITY: LegalEntityForm = {
  fullName: '',
  nameLocative: '',
  shortName: '',
  edrpou: '',
  address: '',
  postalCode: '',
  phone: '',
  email: '',
  letterNumberPrefix: '',
  headPosition: 'Директор',
  headName: '',
  responsibleName: '',
  responsiblePosition: '',
  responsiblePhone: '',
  reservationQuotaPercent: '',
  reservationQuotaDocName: '',
  reservationQuotaAuthority: '',
  reservationQuotaDocDate: '',
  reservationQuotaDocNumber: '',
  reservationQuotaValidUntil: '',
  notifyEmails: '',
};

/** Company page in YouControl (free part: requisites, head, court cases, sanctions). */
export const YOUCONTROL_COMPANY_URL = 'https://youcontrol.com.ua/catalog/company_details/{code}/';

/** Roles the head / the responsible person can get. */
export const ACCESS_ROLE_OPTIONS: SelectOption<AccessRole>[] = [
  { value: 'HR', label: 'Відповідальний за облік', hint: 'працівники, листи, звіти своєї юрособи' },
  { value: 'DIRECTOR', label: 'Директор', hint: 'ще й реквізити, доступи й користувачі юрособи' },
  {
    value: 'ENTITY_ADMIN',
    label: 'Адміністратор юрособи',
    hint: 'як директор; призначає лише головний адміністратор',
  },
];

/** Words about the person in the UI. */
export const PERSON_TEXT: Record<EntityPerson, { who: string; whom: string; path: string }> = {
  HEAD: { who: 'Керівник', whom: 'керівника', path: 'head' },
  RESPONSIBLE: { who: 'Відповідальний', whom: 'відповідального', path: 'responsible' },
};

/** A new legal entity has no accounts yet. */
export const NO_PEOPLE: EntityPeople = { HEAD: null, RESPONSIBLE: null };

/** The e-mails about the reservation quota a legal entity may turn on or off. */
export const QUOTA_NOTIFY_OPTIONS: {
  key: 'exceeded' | 'decreased' | 'expiring';
  label: string;
  hint: string;
}[] = [
  {
    key: 'exceeded',
    label: 'Квоту перевищено',
    hint: 'одразу, один раз — і знову, коли перевищення зросте',
  },
  {
    key: 'decreased',
    label: 'Вільних місць поменшало після перерахунку',
    hint: 'напр. після звільнення',
  },
  { key: 'expiring', label: 'Рішення про квоту закінчується', hint: 'за 14 днів до кінця дії' },
];

/** Short headers of the legal entities table; the full text is in the tooltip. */
export const LEGAL_ENTITY_TABLE_HEADERS = {
  name: { short: 'Юрособа', full: 'Юридична особа' },
  edrpou: { short: 'ЄДРПОУ', full: 'Код ЄДРПОУ' },
  head: { short: 'Керівник', full: 'Керівник юрособи — підписує документи' },
  responsible: { short: 'Відповідальний', full: 'Відповідальний за військовий облік' },
  quota: { short: 'Квота', full: 'Квота бронювання: заброньовано з дозволених' },
  employees: { short: 'Прац.', full: 'Працівників — працюючі сьогодні, без звільнених' },
} as const;
