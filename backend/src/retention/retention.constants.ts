/** Cards read per query of the daily job; each one is anonymised in its own transaction. */
export const RETENTION_BATCH_SIZE = 50;

/** At most so many cards per run: the daily job has a 10-minute limit, the rest go the next day. */
export const RETENTION_MAX_PER_RUN = 2000;

/** The last name an anonymised card shows in the lists (the column cannot be empty in the forms). */
export const ANONYMISED_LAST_NAME = 'Знеособлено';

/**
 * The columns of the card kept after the anonymisation — for the statistics (headcount by legal entity, gender,
 * hire / dismissal) and for the links of the archive documents (letters, change notices) to the card.
 * Every other column of the card is reset to its default (empty / null), new columns included.
 */
export const RETENTION_KEPT_COLUMNS: ReadonlySet<string> = new Set([
  'id',
  'legalEntityId',
  'gender',
  'hireDate',
  'dismissalDate',
  'anonymisedAt',
  'createdAt',
  'updatedAt',
]);

/** The audit entity of the single entry a run leaves (the count of anonymised cards, never a name or an id). */
export const RETENTION_AUDIT_ENTITY = 'retention';

/** The audit entity of the employee cards: their entries keep who / when / which fields, the values are removed. */
export const EMPLOYEE_AUDIT_ENTITY = 'employee';
