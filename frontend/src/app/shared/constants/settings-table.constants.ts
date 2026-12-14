/**
 * Short column headers of the settings tables: `short` in the header, `full` in its tooltip, so a narrow
 * column does not wrap the header into several lines.
 */
export const USERS_TABLE_HEADERS = {
  lastLogin: { short: 'Вхід', full: 'Останній вхід' },
  notify: { short: 'Листи', full: 'Нагадування на пошту' },
} as const;

export const QUOTA_TABLE_HEADERS = {
  base: { short: 'База', full: 'База: військовозобов’язані чоловіки, що працюють' },
  quota: { short: 'Місць', full: 'Місць за квотою' },
  reserved: { short: 'Заброн.', full: 'Заброньовано підприємством' },
} as const;

export const SIGNUPS_TABLE_HEADERS = {
  company: { short: 'ЄДРПОУ', full: 'Код ЄДРПОУ і email' },
  signer: { short: 'Підписант', full: 'Підписант (сертифікат КЕП)' },
  head: { short: 'Керівник', full: 'Керівник за ЄДР' },
} as const;

export const SECURITY_TABLE_HEADERS = {
  account: { short: 'Хто', full: 'Обліковий запис' },
  from: { short: 'Звідки', full: 'IP-адреса і пристрій' },
  mail: { short: 'Лист', full: 'Лист керівникам про подію' },
} as const;

export const HR_SYNC_TABLE_HEADERS = {
  changes: { short: 'Зміни', full: 'Що зміниться' },
} as const;
