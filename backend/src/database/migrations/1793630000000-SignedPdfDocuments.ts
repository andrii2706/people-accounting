import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 18.12.2026: the sign-up statement and the offer acceptance are PDF. The PDF is rendered once when the document is
 * formed and kept in the storage; `documentKey` names it, and the download, the KEP check and the letter to the
 * vendor read those bytes. null — a row formed before (its `document` text is what was signed).
 */
export class SignedPdfDocuments1793630000000 implements MigrationInterface {
  name = 'SignedPdfDocuments1793630000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "signup_requests" ADD COLUMN IF NOT EXISTS "documentKey" varchar(300)`);
    await q.query(`ALTER TABLE "offer_signatures" ADD COLUMN IF NOT EXISTS "documentKey" varchar(300)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "offer_signatures" DROP COLUMN IF EXISTS "documentKey"`);
    await q.query(`ALTER TABLE "signup_requests" DROP COLUMN IF EXISTS "documentKey"`);
  }
}
