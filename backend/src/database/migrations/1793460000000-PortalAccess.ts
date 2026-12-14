import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 26.11.2026: the entrance from the portal lets in only an account of this module — tied to the user of the portal
 * at its first entrance («portalUserId»), never created by a ticket; the used tickets of the portal in the database
 * (every server of the module sees them).
 */
export class PortalAccess1793460000000 implements MigrationInterface {
  name = 'PortalAccess1793460000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "portalUserId" uuid`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_portalUserId" ON "users" ("portalUserId") WHERE "portalUserId" IS NOT NULL`,
    );
    await q.query(`CREATE TABLE IF NOT EXISTS "used_sso_tickets" (
      "jti" varchar(64) NOT NULL,
      "expiresAt" timestamptz NOT NULL,
      CONSTRAINT "PK_used_sso_tickets" PRIMARY KEY ("jti")
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "used_sso_tickets"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_users_portalUserId"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "portalUserId"`);
  }
}
