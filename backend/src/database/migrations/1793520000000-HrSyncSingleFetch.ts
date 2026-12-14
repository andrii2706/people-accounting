import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1C: the data are taken ONCE per legal entity, a repeat only with the approval of the director. The «once or
 * ongoing» choice and the daily read are gone: every integration becomes the single-fetch one — an entity that
 * has already got data of 1C (also in the former ongoing mode) is locked from the start.
 */
export class HrSyncSingleFetch1793520000000 implements MigrationInterface {
  name = 'HrSyncSingleFetch1793520000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" ADD "fetchedAt" timestamptz`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" ADD "disconnected" boolean NOT NULL DEFAULT false`);
    // fetched before: an applied single load, a delivery in the history, a push, or a run that brought data
    await queryRunner.query(`
      UPDATE "hr_sync_settings" s SET "fetchedAt" = COALESCE(
        s."completedAt",
        (SELECT max(b."receivedAt") FROM "hr_sync_batches" b WHERE b."legalEntityId" = s."legalEntityId"),
        s."firstPushAt",
        CASE WHEN s."lastStatus" IS NOT NULL AND s."lastStatus" <> 'FAILED' THEN s."lastRunAt" END
      )`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" DROP COLUMN "frequency"`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" DROP COLUMN "completedAt"`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" DROP COLUMN "scheduleEnabled"`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" DROP COLUMN "scheduleHour"`);
    await queryRunner.query(`
      CREATE TABLE "hr_sync_fetch_requests" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "legalEntityId" uuid NOT NULL REFERENCES "legal_entities"("id") ON DELETE CASCADE,
        "status" varchar(10) NOT NULL DEFAULT 'PENDING',
        "reason" text NOT NULL,
        "requestedById" uuid NOT NULL,
        "requestedBy" varchar(200) NOT NULL DEFAULT '',
        "requestedAt" timestamptz NOT NULL DEFAULT now(),
        "decidedById" uuid,
        "decidedBy" varchar(200) NOT NULL DEFAULT '',
        "decidedAt" timestamptz,
        "decisionComment" text NOT NULL DEFAULT '',
        "expiresAt" timestamptz,
        "usedAt" timestamptz
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_hr_sync_fetch_requests_entity" ON "hr_sync_fetch_requests" ("legalEntityId", "requestedAt")`,
    );
    // one waiting request per legal entity, whatever the race
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_hr_sync_fetch_requests_pending" ON "hr_sync_fetch_requests" ("legalEntityId") WHERE "status" = 'PENDING'`,
    );
  }

  /**
   * Restores the columns. The former «ongoing» choice is not known any more — everything comes back as a single
   * load (ONCE, no schedule), so nothing starts reading 1C by itself after a rollback.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "hr_sync_fetch_requests"`);
    await queryRunner.query(`DELETE FROM "hr_sync_settings" WHERE "disconnected"`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" ADD "scheduleHour" int NOT NULL DEFAULT 6`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" ADD "scheduleEnabled" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" ADD "completedAt" timestamptz`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" ADD "frequency" varchar(10) NOT NULL DEFAULT 'ONGOING'`);
    await queryRunner.query(`UPDATE "hr_sync_settings" SET "frequency" = 'ONCE', "completedAt" = "fetchedAt"`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" DROP COLUMN "disconnected"`);
    await queryRunner.query(`ALTER TABLE "hr_sync_settings" DROP COLUMN "fetchedAt"`);
  }
}
