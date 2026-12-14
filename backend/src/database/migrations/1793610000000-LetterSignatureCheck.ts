import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 14.12.2026: the signatures under letters get the same full KEP check as the sign-up and the offer (jkurwa:
 * the chain to a qualified provider, OCSP). `letter_signatures` is immutable, so every check (at the upload and
 * «Перевірити ще раз») is a row of its own; append-only as the signatures are.
 */
export class LetterSignatureCheck1793610000000 implements MigrationInterface {
  name = 'LetterSignatureCheck1793610000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "letter_signature_checks" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "signatureId" uuid NOT NULL,
      "letterId" uuid NOT NULL,
      "status" varchar(20) NOT NULL,
      "level" varchar(20),
      "reason" varchar(40),
      "signerName" varchar(300) NOT NULL DEFAULT '',
      "provider" varchar(300) NOT NULL DEFAULT '',
      "certificateSerial" varchar(100) NOT NULL DEFAULT '',
      "chainOk" boolean,
      "ocspStatus" varchar(20),
      "ocspAt" timestamptz,
      "checkedById" uuid,
      "checkedAt" timestamptz NOT NULL,
      CONSTRAINT "PK_letter_signature_checks" PRIMARY KEY ("id"),
      CONSTRAINT "FK_letter_signature_checks_signature" FOREIGN KEY ("signatureId") REFERENCES "letter_signatures"("id") ON DELETE RESTRICT
    )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_letter_signature_checks_signature" ON "letter_signature_checks" ("signatureId", "checkedAt")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_letter_signature_checks_letter" ON "letter_signature_checks" ("letterId")`,
    );
    // like the signatures: UPDATE/DELETE are forbidden at the DB level (even bypassing the app)
    await q.query(
      `CREATE OR REPLACE FUNCTION letter_signature_checks_append_only() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'letter_signature_checks: записи перевірок незмінні'; END $$ LANGUAGE plpgsql`,
    );
    await q.query(`DROP TRIGGER IF EXISTS letter_signature_checks_append_only ON "letter_signature_checks"`);
    await q.query(
      `CREATE TRIGGER letter_signature_checks_append_only BEFORE UPDATE OR DELETE ON "letter_signature_checks" FOR EACH ROW EXECUTE FUNCTION letter_signature_checks_append_only()`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "letter_signature_checks"`);
    await q.query(`DROP FUNCTION IF EXISTS letter_signature_checks_append_only()`);
  }
}
