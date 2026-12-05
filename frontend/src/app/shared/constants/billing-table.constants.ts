/**
 * Short column headers of the billing tables (the vendor's subscriptions, invoices and bank; the client's
 * «Оплата»): `short` in the header, `full` in its tooltip.
 */
export const VENDOR_SUBSCRIPTIONS_HEADERS = {
  owner: { short: 'Власник', full: 'Хто зареєструвався' },
  trial: { short: 'Пробний', full: 'Пробний період до' },
  paid: { short: 'Оплач. до', full: 'Оплачено до' },
  unpaid: { short: 'Неоплач.', full: 'Неоплачених рахунків' },
} as const;

export const INVOICE_TABLE_HEADERS = {
  number: { short: '№ і дата', full: 'Номер і дата рахунку' },
  period: { short: 'Період', full: 'Період доступу, за який рахунок' },
  paid: { short: 'Оплачено', full: 'Коли оплату зараховано і як (виписка банку чи постачальник)' },
} as const;

/** «Платіжки» on «Мої оплати»: the payment orders of the legal entity the bank statement showed. */
export const PAYMENT_TABLE_HEADERS = {
  date: { short: 'Дата', full: 'Дата платежу у виписці банку' },
  doc: { short: '№ платіжки', full: 'Номер платіжного доручення в банку' },
  invoice: { short: 'Рахунок', full: 'Рахунок, який оплачено цією платіжкою' },
} as const;

export const BANK_TABLE_HEADERS = {
  entity: { short: 'Кому', full: 'Зарахувати юрособі (на скільки місяців)' },
} as const;

/** The name of a downloaded invoice when the server gives none. */
export const INVOICE_FALLBACK_NAME = 'rakhunok.docx';
