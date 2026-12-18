import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 18.12.2026: a legal entity may work on a bilateral service contract instead of the public offer. The vendor uploads
 * the PDF and both parties' KEP signatures (`service_contracts`); once both are checked the legal entity's
 * `contractBasis` becomes CONTRACT and the offer is no longer asked of it.
 */
export class ServiceContracts1793650000000 implements MigrationInterface {
  name = 'ServiceContracts1793650000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "service_contracts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "legalEntityId" uuid NOT NULL,
        "number" varchar(50) NOT NULL,
        "date" date NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'DRAFT',
        "documentKey" varchar(300) NOT NULL,
        "documentSha256" varchar(64) NOT NULL,
        "customerSignatureKey" varchar(300),
        "vendorSignatureKey" varchar(300),
        "customerSignerName" varchar(300) NOT NULL DEFAULT '',
        "customerSignerIssuer" varchar(500) NOT NULL DEFAULT '',
        "customerKepLevel" varchar(10),
        "vendorSignerName" varchar(300) NOT NULL DEFAULT '',
        "vendorSignerIssuer" varchar(500) NOT NULL DEFAULT '',
        "vendorKepLevel" varchar(10),
        "createdById" uuid,
        "signedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_service_contracts" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_service_contracts_status" CHECK ("status" IN ('DRAFT', 'SIGNED')),
        CONSTRAINT "FK_service_contracts_entity" FOREIGN KEY ("legalEntityId")
          REFERENCES "legal_entities"("id") ON DELETE CASCADE
      )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_service_contracts_number" ON "service_contracts" ("legalEntityId", "number")`,
    );
    await q.query(
      `ALTER TABLE "legal_entities" ADD COLUMN IF NOT EXISTS "contractBasis" varchar(10) NOT NULL DEFAULT 'OFFER'`,
    );
    await q.query(`ALTER TABLE "legal_entities" DROP CONSTRAINT IF EXISTS "CHK_legal_entities_contract_basis"`);
    await q.query(
      `ALTER TABLE "legal_entities" ADD CONSTRAINT "CHK_legal_entities_contract_basis" CHECK ("contractBasis" IN ('OFFER', 'CONTRACT'))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "legal_entities" DROP CONSTRAINT IF EXISTS "CHK_legal_entities_contract_basis"`);
    await q.query(`ALTER TABLE "legal_entities" DROP COLUMN IF EXISTS "contractBasis"`);
    await q.query(`DROP TABLE IF EXISTS "service_contracts"`);
  }
}
