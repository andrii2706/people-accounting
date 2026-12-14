/** Document titles of the outgoing letter types. */
export const LETTER_TYPE_TITLES = {
  CHANGE_NOTICE: 'Повідомлення про зміну облікових даних',
  LISTS: 'Списки персонального військового обліку',
  OPERATIONAL_REPORT: 'Відомість оперативного обліку',
  VTO_STATEMENT: 'Відомість про наявність і технічний стан транспортних засобів і техніки',
  VTO_DISPOSAL_NOTICE: 'Повідомлення про відчуження транспортних засобів',
  OTHER: 'Лист',
} as const;

/** Every type of an outgoing letter (the filter of the register). */
export const LETTER_TYPES = [
  'CHANGE_NOTICE',
  'LISTS',
  'OPERATIONAL_REPORT',
  'VTO_STATEMENT',
  'VTO_DISPOSAL_NOTICE',
  'OTHER',
] as const;

/** A notice entered by hand (sent before the system) has no document here. */
export const EXTERNAL_NO_DOCUMENT = 'Повідомлення внесено вручну — його надіслано поза системою, документа тут немає';

/** Labels for at most this many letters in one file / print. */
export const LABELS_MAX_LETTERS = 200;

/** Ways of handing a letter over to the TCK (the order of the choice on the letter page). */
export const SENT_METHODS = ['POST', 'HAND', 'EDMS', 'EMAIL'] as const;

/** Proof of sending: a scan or a photo of the stamped copy, the post receipt, the delivery notice. */
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const PROOFS_PER_LETTER = 10;
export const PROOF_MIME = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png' } as const;
export const PROOF_ONLY_SENT = 'Підтвердження додається до переданого листа — спершу позначте його переданим у ТЦК';

/** Notices on a page of «Надіслані» (Повідомлення ТЦК). */
export const NOTICE_REGISTRY_PAGE = 50;
export const NOTICE_STATES = ['draft', 'sent', 'received'] as const;
