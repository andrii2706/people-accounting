import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Old rank titles (рядовий, прапорщик…, negative codes in military/ranks.ts) need no column; «Інше звання» keeps
 * the title as written in the document and its composition. Existing ranks 0–22 are not touched.
 */
export class LegacyRanks1793510000000 implements MigrationInterface {
  name = 'LegacyRanks1793510000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "employees" ADD "rankCustom" character varying(60)`);
    await q.query(`ALTER TABLE "employees" ADD "rankCustomComposition" character varying(20)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // the code before this migration knows only 0–22: an old title goes back to its equivalent, «Інше звання»
    // (its title is in the dropped column) is left without a rank
    await q.query(
      `UPDATE "employees" SET "rankCode" = CASE "rankCode"
        WHEN -1 THEN 2 WHEN -2 THEN 3 WHEN -3 THEN 7 WHEN -4 THEN 8 WHEN -5 THEN 9 WHEN -6 THEN 21 WHEN -7 THEN 22
        ELSE NULL END
      WHERE "rankCode" < 0`,
    );
    await q.query(`ALTER TABLE "employees" DROP COLUMN "rankCustomComposition"`);
    await q.query(`ALTER TABLE "employees" DROP COLUMN "rankCustom"`);
  }
}
