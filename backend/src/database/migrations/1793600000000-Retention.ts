import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 14.12.2026: the retention term of personal data (RETENTION_DISMISSED_YEARS, off by default). The daily job
 * anonymises the cards of those dismissed longer ago than the term and marks them here; the partial index keeps
 * the daily search of the cards still to be anonymised cheap.
 */
export class Retention1793600000000 implements MigrationInterface {
  name = 'Retention1793600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "anonymisedAt" timestamptz`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_employees_retention_due" ON "employees" ("dismissalDate") ` +
        `WHERE "anonymisedAt" IS NULL AND "dismissalDate" IS NOT NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_employees_retention_due"`);
    await q.query(`ALTER TABLE "employees" DROP COLUMN IF EXISTS "anonymisedAt"`);
  }
}
