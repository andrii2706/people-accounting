import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 18.12.2026: every document signed with KEP goes to the vendor's mailbox, not only the offer — the sign-up
 * statement and the bilateral service contract too. The outbox row names its document by `kind` + `sourceId`
 * (the offer signature, the sign-up request or the service contract); one automatic letter per document.
 * The letters already queued are OFFER letters. The foreign key to `offer_signatures` goes: the id is not always
 * an offer signature any more.
 */
export class ContractMailKinds1793640000000 implements MigrationInterface {
  name = 'ContractMailKinds1793640000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "contract_mail_outbox" ADD COLUMN IF NOT EXISTS "kind" varchar(16) NOT NULL DEFAULT 'OFFER'`,
    );
    await q.query(`ALTER TABLE "contract_mail_outbox" DROP CONSTRAINT IF EXISTS "CHK_contract_mail_outbox_kind"`);
    await q.query(
      `ALTER TABLE "contract_mail_outbox" ADD CONSTRAINT "CHK_contract_mail_outbox_kind" CHECK ("kind" IN ('OFFER', 'SIGNUP', 'CONTRACT'))`,
    );
    await q.query(`ALTER TABLE "contract_mail_outbox" DROP CONSTRAINT IF EXISTS "FK_contract_mail_outbox_signature"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_contract_mail_outbox_auto"`);
    await q.query(`ALTER TABLE "contract_mail_outbox" RENAME COLUMN "offerSignatureId" TO "sourceId"`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_contract_mail_outbox_auto" ON "contract_mail_outbox" ("kind", "sourceId") WHERE "requestedById" IS NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    // only the offers had letters before: the others cannot point at an offer signature
    await q.query(`DELETE FROM "contract_mail_outbox" WHERE "kind" <> 'OFFER'`);
    // nor at a signature that is gone (with no FK, its letter outlived a deleted legal entity)
    await q.query(
      `DELETE FROM "contract_mail_outbox" o WHERE NOT EXISTS (SELECT 1 FROM "offer_signatures" s WHERE s."id" = o."sourceId")`,
    );
    await q.query(`DROP INDEX IF EXISTS "UQ_contract_mail_outbox_auto"`);
    await q.query(`ALTER TABLE "contract_mail_outbox" RENAME COLUMN "sourceId" TO "offerSignatureId"`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_contract_mail_outbox_auto" ON "contract_mail_outbox" ("offerSignatureId") WHERE "requestedById" IS NULL`,
    );
    await q.query(`ALTER TABLE "contract_mail_outbox" ADD CONSTRAINT "FK_contract_mail_outbox_signature" FOREIGN KEY ("offerSignatureId")
      REFERENCES "offer_signatures"("id") ON DELETE CASCADE`);
    await q.query(`ALTER TABLE "contract_mail_outbox" DROP CONSTRAINT IF EXISTS "CHK_contract_mail_outbox_kind"`);
    await q.query(`ALTER TABLE "contract_mail_outbox" DROP COLUMN IF EXISTS "kind"`);
  }
}
