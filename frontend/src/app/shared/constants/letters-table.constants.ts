import type { LetterType } from '../interfaces/letter.interface';

/** Short headers of the journal of outgoing letters; the full text is in the tooltip. */
export const LETTER_LIST_HEADERS = {
  number: { short: 'Вих. №', full: 'Вихідний номер' },
  date: { short: 'Дата', full: 'Дата листа' },
  type: { short: 'Тип', full: 'Тип листа' },
  subject: { short: 'Зміст', full: 'Короткий зміст листа' },
  addressee: { short: 'Адресат', full: 'ТЦК та СП, якому адресовано лист' },
  status: { short: 'Статус', full: 'Статус і передача до ТЦК' },
} as const;

/** Letter types in a narrow column; the full name is in the tooltip. */
export const LETTER_TYPE_SHORT: Record<LetterType, string> = {
  CHANGE_NOTICE: 'Повідомлення',
  LISTS: 'Списки',
  OPERATIONAL_REPORT: 'Відомість',
  VTO_STATEMENT: 'Відомість ВТО',
  VTO_DISPOSAL_NOTICE: 'Відчуження ТЗ',
  OTHER: 'Інше',
};

/** Short headers of «Сформовані й надіслані» (notices to the TCK). */
export const SENT_NOTICE_HEADERS = {
  employee: { short: 'Працівник', full: 'Працівник, про якого повідомлення' },
  change: { short: 'Зміна', full: 'Зміна облікових даних і з якої дати' },
  letter: { short: 'Лист до ТЦК', full: 'Вихідний лист до ТЦК, статус і передача' },
} as const;
