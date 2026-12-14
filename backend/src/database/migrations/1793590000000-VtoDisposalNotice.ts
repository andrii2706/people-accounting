import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 14.12.2026: the notice to the TCK within 7 days of a vehicle leaving the enterprise (p. 15 of the Regulation on the
 * military transport duty, CMU resolution No. 1921) — how it left (sold, written off, handed over) and to whom (the new
 * owner, encrypted by the application). The letter itself (type VTO_DISPOSAL_NOTICE) needs no schema change.
 */
export class VtoDisposalNotice1793590000000 implements MigrationInterface {
  name = 'VtoDisposalNotice1793590000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "vto_vehicles" ADD COLUMN IF NOT EXISTS "disposalBasis" varchar(20)`);
    await q.query(`ALTER TABLE "vto_vehicles" ADD COLUMN IF NOT EXISTS "disposedTo" text NOT NULL DEFAULT ''`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "vto_vehicles" DROP COLUMN IF EXISTS "disposedTo"`);
    await q.query(`ALTER TABLE "vto_vehicles" DROP COLUMN IF EXISTS "disposalBasis"`);
  }
}
