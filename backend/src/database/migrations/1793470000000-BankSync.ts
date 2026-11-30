import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 29.11.2026: the payments come from the bank by themselves — twice a working day (9:00 — the day before and the
 * days off, 17:00 — today) the statement of the account of the seller is read and the invoices it recognises are
 * paid. Every payment read is kept once; the ones not recognised wait for the vendor. How and from which payment an
 * invoice was paid; when it was sent by mail.
 */
export class BankSync1793470000000 implements MigrationInterface {
  name = 'BankSync1793470000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "bank_transactions" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "fingerprint" varchar(64) NOT NULL,
      "bookedOn" date NOT NULL,
      "amount" numeric(12,2) NOT NULL,
      "payerName" varchar(300) NOT NULL DEFAULT '',
      "payerCode" varchar(12) NOT NULL DEFAULT '',
      "payerIban" varchar(34) NOT NULL DEFAULT '',
      "purpose" varchar(1000) NOT NULL DEFAULT '',
      "docNumber" varchar(60) NOT NULL DEFAULT '',
      "source" varchar(10) NOT NULL,
      "status" varchar(12) NOT NULL,
      "invoiceId" uuid,
      "legalEntityId" uuid,
      "note" varchar(300) NOT NULL DEFAULT '',
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_bank_transactions" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_bank_transactions_fingerprint" UNIQUE ("fingerprint")
    )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_bank_transactions_status" ON "bank_transactions" ("status", "bookedOn")`,
    );
    await q.query(`CREATE TABLE IF NOT EXISTS "bank_sync_runs" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "slot" varchar(20) NOT NULL,
      "fromDay" date NOT NULL,
      "toDay" date NOT NULL,
      "source" varchar(10) NOT NULL,
      "startedAt" timestamptz NOT NULL DEFAULT now(),
      "finishedAt" timestamptz,
      "read" integer NOT NULL DEFAULT 0,
      "added" integer NOT NULL DEFAULT 0,
      "matched" integer NOT NULL DEFAULT 0,
      "unmatched" integer NOT NULL DEFAULT 0,
      "renewed" integer NOT NULL DEFAULT 0,
      "error" varchar(500) NOT NULL DEFAULT '',
      CONSTRAINT "PK_bank_sync_runs" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_bank_sync_runs_slot" UNIQUE ("slot")
    )`);
    await q.query(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "paidHow" varchar(10)`);
    await q.query(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "bankTransactionId" uuid`);
    await q.query(`ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "sentAt" timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "invoices" DROP COLUMN IF EXISTS "sentAt"`);
    await q.query(`ALTER TABLE "invoices" DROP COLUMN IF EXISTS "bankTransactionId"`);
    await q.query(`ALTER TABLE "invoices" DROP COLUMN IF EXISTS "paidHow"`);
    await q.query(`DROP TABLE IF EXISTS "bank_sync_runs"`);
    await q.query(`DROP TABLE IF EXISTS "bank_transactions"`);
  }
}
