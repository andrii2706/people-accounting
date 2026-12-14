/** One run of the retention term in the daily job (no personal data: numbers only). */
export interface RetentionResult {
  /** RETENTION_DISMISSED_YEARS > 0. */
  enabled: boolean;
  /** The term in full years (0 — off). */
  years: number;
  /** Cards dismissed before this day are due (null when off). */
  dismissedBefore: string | null;
  /** Cards anonymised by this run. */
  anonymised: number;
  /** Cards that failed (each in its own transaction — they are tried again the next day). */
  failed: number;
}

/** The copies of the military registration documents of a card (scans / PDF) — removed together with the card data. */
export interface EmployeeFilesRemover {
  removeAllForEmployee(employeeId: string): Promise<unknown>;
}
