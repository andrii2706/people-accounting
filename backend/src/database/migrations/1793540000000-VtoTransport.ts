import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 10.12.2026: «Транспорт (ВТО)» — the statement of the military transport duty (п. 15 of the Regulation, CMU
 * resolution No. 1921). The mark «Водій (оператор, машиніст)» on the card; the vehicles and machinery of a legal
 * entity; the settings of its statement (the TCK, the heads to be notified — encrypted by the application —,
 * the containers and the repair capabilities).
 */
export class VtoTransport1793540000000 implements MigrationInterface {
  name = 'VtoTransport1793540000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "isDriver" boolean NOT NULL DEFAULT false`);
    await q.query(`CREATE TABLE IF NOT EXISTS "vto_vehicles" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "legalEntityId" uuid NOT NULL,
      "type" varchar(100) NOT NULL DEFAULT '',
      "brand" varchar(200) NOT NULL DEFAULT '',
      "plateNumber" varchar(20) NOT NULL DEFAULT '',
      "technicalCondition" varchar(200) NOT NULL DEFAULT '',
      "manufactureYear" int,
      "residualValue" numeric(14,3),
      "acquiredAt" date,
      "disposedAt" date,
      "driverEmployeeId" uuid,
      "notes" varchar(1000) NOT NULL DEFAULT '',
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_vto_vehicles" PRIMARY KEY ("id"),
      CONSTRAINT "FK_vto_vehicles_entity" FOREIGN KEY ("legalEntityId") REFERENCES "legal_entities"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_vto_vehicles_driver" FOREIGN KEY ("driverEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_vto_vehicles_entity" ON "vto_vehicles" ("legalEntityId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_vto_vehicles_driver" ON "vto_vehicles" ("driverEmployeeId")`);
    // a plate is unique within the legal entity among the vehicles not taken off the books
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_vto_vehicles_plate" ON "vto_vehicles" ("legalEntityId", "plateNumber") WHERE "disposedAt" IS NULL AND "plateNumber" <> ''`,
    );
    await q.query(`CREATE TABLE IF NOT EXISTS "vto_settings" (
      "legalEntityId" uuid NOT NULL,
      "tckId" uuid,
      "ownershipForm" varchar(300) NOT NULL DEFAULT '',
      "garageLocation" varchar(500) NOT NULL DEFAULT '',
      "contacts" text NOT NULL DEFAULT '',
      "alertPhone" varchar(20) NOT NULL DEFAULT '',
      "containers" jsonb,
      "repairs" jsonb NOT NULL DEFAULT '[]',
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_vto_settings" PRIMARY KEY ("legalEntityId"),
      CONSTRAINT "FK_vto_settings_entity" FOREIGN KEY ("legalEntityId") REFERENCES "legal_entities"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_vto_settings_tck" FOREIGN KEY ("tckId") REFERENCES "tck"("id") ON DELETE SET NULL
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "vto_settings"`);
    await q.query(`DROP TABLE IF EXISTS "vto_vehicles"`);
    await q.query(`ALTER TABLE "employees" DROP COLUMN IF EXISTS "isDriver"`);
  }
}
