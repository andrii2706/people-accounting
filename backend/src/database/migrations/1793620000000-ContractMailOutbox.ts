import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 15.12.2026: every offer signed with KEP goes to the vendor by e-mail (the document + its .p7s) through an outbox,
 * so a signed contract is never lost silently while the mail is off or failing.
 *  - `contract_mail_outbox`: one automatic letter per signature (a partial unique index), «Надіслати ще раз» adds
 *    rows of its own (`requestedById`);
 *  - `billing_settings.contractsEmails` — «Пошта для підписаних договорів»;
 *  - the backfill: every offer already SIGNED gets its PENDING letter once (the daily job sends 20 a run).
 */
export class ContractMailOutbox1793620000000 implements MigrationInterface {
  name = 'ContractMailOutbox1793620000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "contract_mail_outbox" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "offerSignatureId" uuid NOT NULL,
      "legalEntityId" uuid NOT NULL,
      "status" varchar(10) NOT NULL DEFAULT 'PENDING',
      "attempts" integer NOT NULL DEFAULT 0,
      "lastError" varchar(200) NOT NULL DEFAULT '',
      "sentAt" timestamptz,
      "requestedById" uuid,
      "alertedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_contract_mail_outbox" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_contract_mail_outbox_status" CHECK ("status" IN ('PENDING', 'SENT', 'FAILED')),
      CONSTRAINT "FK_contract_mail_outbox_signature" FOREIGN KEY ("offerSignatureId")
        REFERENCES "offer_signatures"("id") ON DELETE CASCADE
    )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_contract_mail_outbox_auto" ON "contract_mail_outbox" ("offerSignatureId") WHERE "requestedById" IS NULL`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_contract_mail_outbox_status" ON "contract_mail_outbox" ("status", "createdAt")`,
    );
    await q.query(
      `ALTER TABLE "billing_settings" ADD COLUMN IF NOT EXISTS "contractsEmails" varchar(1000) NOT NULL DEFAULT ''`,
    );
    // the offers signed before the outbox: queued once, oldest first by their signing time
    await q.query(`INSERT INTO "contract_mail_outbox" ("offerSignatureId", "legalEntityId", "status", "createdAt")
      SELECT s."id", s."legalEntityId", 'PENDING', COALESCE(s."signedAt", s."createdAt")
      FROM "offer_signatures" s
      WHERE s."status" = 'SIGNED'
      ON CONFLICT ("offerSignatureId") WHERE "requestedById" IS NULL DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "contract_mail_outbox"`);
    await q.query(`ALTER TABLE "billing_settings" DROP COLUMN IF EXISTS "contractsEmails"`);
  }
}
