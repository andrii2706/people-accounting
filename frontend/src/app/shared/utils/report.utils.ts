import type { OperationalRow } from '../interfaces/report.interface';

/** The people of an operational report: «1.» (liable incl. reservists) and «2.» (conscripts); the rest are parts. */
export function operationalTotal(rows: readonly OperationalRow[]): number {
  return rows
    .filter((r) => r.code === '1.' || r.code === '2.')
    .reduce((sum, r) => sum + r.total, 0);
}
