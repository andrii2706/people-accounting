import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How a letter was handed over to the TCK and what proves it: the way (Ukrposhta, by hand, EDMS, e-mail),
 * the tracking / registration number, the TCK incoming number and date, and the proof files
 * (a stamped copy, a post receipt, a delivery notice).
 */
export class LetterDelivery1793490000000 implements MigrationInterface {
  name = 'LetterDelivery1793490000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "outgoing_letters" ADD "sentMethod" character varying(20)`);
    await q.query(`ALTER TABLE "outgoing_letters" ADD "sentTrack" character varying(100) NOT NULL DEFAULT ''`);
    await q.query(`ALTER TABLE "outgoing_letters" ADD "receivedNumber" character varying(50) NOT NULL DEFAULT ''`);
    await q.query(`ALTER TABLE "outgoing_letters" ADD "receivedDate" date`);
    await q.query(
      `CREATE TABLE "letter_proofs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "letterId" uuid NOT NULL,
        "fileKey" character varying(500) NOT NULL,
        "fileName" character varying(200) NOT NULL,
        "mime" character varying(50) NOT NULL,
        "size" integer NOT NULL,
        "sha256" character varying(64) NOT NULL,
        "uploadedById" uuid,
        "uploadedByName" character varying(300) NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_letter_proofs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_bceecce8331ff0b11b8ffd1a890" FOREIGN KEY ("letterId") REFERENCES "outgoing_letters"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION
      )`,
    );
    await q.query(`CREATE INDEX "IDX_bceecce8331ff0b11b8ffd1a89" ON "letter_proofs" ("letterId")`);
    await q.query(`CREATE UNIQUE INDEX "IDX_068f8c27b6b1db918a83693ae6" ON "letter_proofs" ("letterId", "sha256")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "letter_proofs"`);
    await q.query(`ALTER TABLE "outgoing_letters" DROP COLUMN "receivedDate"`);
    await q.query(`ALTER TABLE "outgoing_letters" DROP COLUMN "receivedNumber"`);
    await q.query(`ALTER TABLE "outgoing_letters" DROP COLUMN "sentTrack"`);
    await q.query(`ALTER TABLE "outgoing_letters" DROP COLUMN "sentMethod"`);
  }
}
