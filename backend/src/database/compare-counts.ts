/**
 * Compares two copies of the database after a move to another Cloud SQL instance or project: the row counts of the main
 * tables and the time of the last audit_log record. Prints numbers only, never a row.
 *
 * Run by PHASE=verify of infra/move-project.sh as a Cloud Run Job (both instances attached):
 *   OLD_DATABASE_URL=… NEW_DATABASE_URL=… node dist/database/compare-counts.js
 * Exit code 1 — the copies differ (the switch must not go on).
 */
import { pathToFileURL } from 'node:url';
import pg from 'pg';

export const COUNTED_TABLES = [
  'employees',
  'legal_entities',
  'users',
  'outgoing_letters',
  'audit_log',
  'migrations',
] as const;

export interface DbSnapshot {
  counts: Record<string, number>;
  /** max("createdAt") of audit_log, ISO; null — the table is empty */
  lastAuditAt: string | null;
}

/** What differs between the old and the new copy; empty — they match. */
export function differences(old: DbSnapshot, next: DbSnapshot): string[] {
  const found = COUNTED_TABLES.filter((t) => old.counts[t] !== next.counts[t]).map(
    (t) => `${t}: ${old.counts[t]} → ${next.counts[t]}`,
  );
  if (old.lastAuditAt !== next.lastAuditAt)
    found.push(`audit_log max(createdAt): ${old.lastAuditAt} → ${next.lastAuditAt}`);
  return found;
}

async function snapshot(connectionString: string): Promise<DbSnapshot> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const counts: Record<string, number> = {};
    for (const table of COUNTED_TABLES) {
      const { rows } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM "${table}"`);
      counts[table] = Number(rows[0].n);
    }
    const { rows } = await client.query<{ at: Date | null }>('SELECT max("createdAt") AS at FROM "audit_log"');
    return { counts, lastAuditAt: rows[0].at ? rows[0].at.toISOString() : null };
  } finally {
    await client.end();
  }
}

async function main() {
  const oldUrl = process.env.OLD_DATABASE_URL;
  const newUrl = process.env.NEW_DATABASE_URL;
  if (!oldUrl || !newUrl) throw new Error('OLD_DATABASE_URL and NEW_DATABASE_URL are required');
  const [old, next] = await Promise.all([snapshot(oldUrl), snapshot(newUrl)]);
  for (const table of COUNTED_TABLES) {
    const mark = old.counts[table] === next.counts[table] ? 'OK' : 'DIFFERS';
    console.log(`${table}: old ${old.counts[table]}, new ${next.counts[table]} — ${mark}`);
  }
  console.log(`audit_log max(createdAt): old ${old.lastAuditAt}, new ${next.lastAuditAt}`);
  const diff = differences(old, next);
  if (diff.length) {
    console.error(`MISMATCH: ${diff.join('; ')}`);
    process.exitCode = 1;
  } else {
    console.log('MATCH: the copies are the same');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(`compare-counts failed: ${(err as Error).message}`);
    process.exitCode = 1;
  });
}
