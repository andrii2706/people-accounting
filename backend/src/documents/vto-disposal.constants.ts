/**
 * Texts of the notice to the TCK about vehicles that left the enterprise — p. 15 of the Regulation on the military
 * transport duty (CMU resolution No. 1921 of 28.12.2000): within 7 days of the disposal. To be checked against the
 * official text of the Regulation before release (as the other forms).
 */

export const VTO_DISPOSAL_SUBJECT = 'Щодо відчуження транспортних засобів і техніки';

/** The first paragraph; `org` — the short name of the enterprise. */
export const VTO_DISPOSAL_BODY = (org: string) =>
  'Відповідно до п. 15 Положення про військово-транспортний обов’язок, затвердженого постановою Кабінету Міністрів ' +
  'України від 28 грудня 2000 року № 1921, у семиденний строк повідомляємо про відчуження (продаж, списання, ' +
  `передачу) транспортних засобів і техніки, що перебували на обліку ${org}, та зняття їх з обліку:`;

export const VTO_DISPOSAL_NOTE =
  'З дати відчуження зазначені транспортні засоби і техніка не включаються до відомості про наявність і технічний ' +
  'стан транспортних засобів і техніки (додаток 1 до Положення).';

export const VTO_DISPOSAL_HEADERS = [
  '№ з/п',
  'Тип',
  'Марка',
  'Державний номер',
  'Рік випуску',
  'Дата відчуження (зняття з обліку)',
  'Підстава',
  'Кому передано (найменування, код)',
];

/** Twips of the columns over the portrait content width (9355). */
export const VTO_DISPOSAL_WIDTHS = [450, 1300, 1400, 1200, 700, 1150, 1155, 2000];
