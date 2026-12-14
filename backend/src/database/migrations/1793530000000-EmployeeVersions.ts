import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 07.12.2026: «Дані станом на дату» and «Повернути попередні дані» — a full version of an employee card per save
 * (employee_versions). The data of a version are one encrypted value. Cards that exist already get their first
 * version from the application (at the first read or before the first change): the snapshot is encrypted with the
 * application key, so nothing is copied here.
 */
export class EmployeeVersions1793530000000 implements MigrationInterface {
  name = 'EmployeeVersions1793530000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "employee_versions" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "employeeId" uuid NOT NULL,
      "number" int NOT NULL,
      "source" varchar(20) NOT NULL,
      "effectiveDate" date NOT NULL,
      "basis" text NOT NULL DEFAULT '',
      "reason" text NOT NULL DEFAULT '',
      "restoredFromId" uuid,
      "auditLogId" uuid,
      "data" text NOT NULL,
      "changedFields" jsonb NOT NULL DEFAULT '[]',
      "createdById" uuid,
      "createdByName" varchar(200) NOT NULL DEFAULT '',
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_employee_versions" PRIMARY KEY ("id"),
      CONSTRAINT "FK_employee_versions_employee" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE
    )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_employee_versions_number" ON "employee_versions" ("employeeId", "number")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_employee_versions_effective" ON "employee_versions" ("employeeId", "effectiveDate")`,
    );
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_employee_versions_audit" ON "employee_versions" ("auditLogId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "employee_versions"`);
  }
}
