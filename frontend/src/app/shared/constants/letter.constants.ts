import type { UiSegmentOption, UiTab } from '@mr/ui';
import type {
  DeliveryForm,
  ExternalNoticeForm,
  ExternalNoticeType,
  LetterType,
  SentMethod,
  SentMethodMeta,
} from '../interfaces/letter.interface';
import type { SelectOption } from '../interfaces/ui.interface';
export const LETTER_TYPE_LABELS: Record<LetterType, string> = {
  CHANGE_NOTICE: 'Повідомлення про зміну даних',
  LISTS: 'Списки (Дод. 5)',
  OPERATIONAL_REPORT: 'Відомість (Дод. 12)',
  VTO_STATEMENT: 'Відомість ВТО (Дод. 1)',
  VTO_DISPOSAL_NOTICE: 'Повідомлення про відчуження ТЗ (ВТО)',
  OTHER: 'Інше',
};

/** What an old (paper) notice reported. */
export const EXTERNAL_NOTICE_TYPES: SelectOption<ExternalNoticeType>[] = [
  { value: 'HIRE', label: 'Прийняття на роботу' },
  { value: 'POSITION', label: 'Переведення / зміна посади' },
  { value: 'DISMISSAL', label: 'Звільнення з роботи' },
  { value: 'DATA', label: 'Зміна облікових даних' },
];

export const EMPTY_EXTERNAL_NOTICE: ExternalNoticeForm = {
  number: '',
  date: '',
  changeType: 'HIRE',
  effectiveDate: '',
  tckId: '',
  description: '',
};

/** The page «Повідомлення ТЦК»: combined letters by TCK (or one card per employee) — remembered per browser. */
export const NOTICES_GROUPED_KEY = 'oblik-notices-grouped';

/** Ways of handing a letter over to the TCK: what each asks for and what proves it. */
export const SENT_METHODS: Record<SentMethod, SentMethodMeta> = {
  POST: {
    label: 'Рекомендований лист з описом вкладення (ф. 107)',
    short: 'Укрпошта',
    hint: 'Опис ф. 107 і касовий чек — ваш доказ відправлення',
    trackLabel: 'Трек-номер (штрихкод) Укрпошти',
    trackPlaceholder: 'RR123456789UA або 0600012345678',
    proofHint:
      'Фото або скан касового чека й опису вкладення ф. 107 зі штемпелем, згодом — повідомлення про вручення',
    receivedHint: 'Дата вручення — з повідомлення про вручення або трекінгу Укрпошти',
  },
  HAND: {
    label: 'ТЦК ставить відмітку на вашому примірнику',
    short: 'Нарочно',
    hint: 'Штамп ТЦК із вхідним номером і датою на копії — доказ отримання',
    trackLabel: null,
    trackPlaceholder: '',
    proofHint: 'Скан або фото вашого примірника зі штампом ТЦК (вхідний № і дата)',
    receivedHint: 'Вхідний № і дата — зі штампа ТЦК на вашому примірнику',
  },
  EDMS: {
    label: 'Система електронного документообігу (СЕВ ОВВ)',
    short: 'СЕД',
    hint: 'Квитанція про доставку й реєстрацію в ТЦК — доказ отримання',
    trackLabel: 'Реєстраційний № у СЕД',
    trackPlaceholder: 'Номер відправлення в системі',
    proofHint: 'Квитанція СЕД про доставку / реєстрацію (PDF або знімок екрана)',
    receivedHint: 'Вхідний № і дата — з квитанції про реєстрацію в ТЦК',
  },
  EMAIL: {
    label: 'Документ підписано КЕП, на офіційну адресу ТЦК',
    short: 'E-mail з КЕП',
    hint: 'Надсилайте лише на офіційну адресу ТЦК і просіть підтвердити реєстрацію',
    trackLabel: 'Адреса e-mail ТЦК',
    trackPlaceholder: 'tck@…gov.ua',
    proofHint: 'Знімок відправленого листа з датою й адресою, відповідь ТЦК про реєстрацію',
    receivedHint: 'Вхідний № і дата — з відповіді ТЦК про реєстрацію',
  },
};

export const SENT_METHOD_OPTIONS: SelectOption<SentMethod>[] = (
  Object.keys(SENT_METHODS) as SentMethod[]
).map((value) => ({ value, label: SENT_METHODS[value].short, hint: SENT_METHODS[value].label }));

export const EMPTY_DELIVERY_FORM: DeliveryForm = {
  method: '',
  track: '',
  sentDate: '',
  receivedNumber: '',
  receivedDate: '',
};

/** Proof files: what the server accepts. */
export const PROOF_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
export const PROOF_MAX_MB = 5;
export const PROOFS_PER_LETTER = 10;

/** Ukrposhta parcel tracking page for a barcode (opens outside the app). */
export const UKRPOSHTA_TRACKING_URL = 'https://track.ukrposhta.ua/tracking_UA.html?barcode=';

/** The page «Повідомлення ТЦК»: what is waiting for a letter and every notice already formed. */
export const NOTICE_TABS: UiTab<'queue' | 'sent'>[] = [
  { id: 'queue', label: 'Черга змін' },
  { id: 'sent', label: 'Сформовані й надіслані' },
];

/** «Надіслані»: by the state of the delivery. */
export const NOTICE_STATE_OPTIONS: UiSegmentOption[] = [
  { value: '', label: 'Усі' },
  { value: 'draft', label: 'Чернетки' },
  { value: 'sent', label: 'Без підтвердження' },
  { value: 'received', label: 'Отримано ТЦК' },
];

/** The search waits for the user to stop typing. */
export const NOTICE_SEARCH_DELAY_MS = 300;
