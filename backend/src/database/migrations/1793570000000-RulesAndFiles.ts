import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 14.12.2026: the rules of military registration (Annex 2, п. 34 of Procedure No. 1487) — the day the employee was
 * acquainted with them under his signature; the copies of his military registration documents kept with the lists
 * (п. 37, 38) — the files themselves are in the storage, encrypted by the application, here only their keys.
 */
export class RulesAndFiles1793570000000 implements MigrationInterface {
  name = 'RulesAndFiles1793570000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "rulesAcknowledgedAt" date`);
    await q.query(`CREATE TABLE IF NOT EXISTS "employee_files" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "employeeId" uuid NOT NULL,
      "kind" varchar(20) NOT NULL DEFAULT 'VOD_COPY',
      "fileKey" varchar(500) NOT NULL,
      "filename" varchar(200) NOT NULL,
      "mime" varchar(50) NOT NULL,
      "size" int NOT NULL,
      "sha256" varchar(64) NOT NULL,
      "createdById" uuid,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_employee_files" PRIMARY KEY ("id"),
      CONSTRAINT "FK_employee_files_employee" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_employee_files_employee" ON "employee_files" ("employeeId")`);
    // the same file twice for one employee is refused
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_employee_files_sha256" ON "employee_files" ("employeeId", "sha256")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "employee_files"`);
    await q.query(`ALTER TABLE "employees" DROP COLUMN IF EXISTS "rulesAcknowledgedAt"`);
  }
}
