import 'reflect-metadata';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditService } from './audit/audit.service.js';
import { buildDataSourceOptions } from './database/data-source.js';
import { MIGRATIONS } from './database/migrations/index.js';
import { ContractMailOutbox1793620000000 } from './database/migrations/1793620000000-ContractMailOutbox.js';
import { AuditLog } from './employees/entities/audit-log.entity.js';
import { LegalEntity } from './legal-entities/legal-entity.entity.js';
import type { MailService } from './notifications/mail.service.js';
import type { StorageService } from './storage/storage.service.js';
import { BillingSettings } from './subscriptions/billing-settings.entity.js';
import { ContractMailOutbox } from './subscriptions/contract-mail-outbox.entity.js';
import { ContractMailService } from './subscriptions/contract-mail.service.js';
import { OfferSignature } from './subscriptions/offer-signature.entity.js';
import { CONTRACT_MAIL_BATCH } from './subscriptions/subscriptions.constants.js';
import { User } from './users/user.entity.js';

/**
 * The outbox of signed contracts on a real database: the migration queues every offer signed before it once (and
 * only once when it runs again), one automatic letter per signature, the daily run sends at most 20 a time.
 * Against a local Postgres only (TEST_PG), all data fictional; skipped when there is none.
 */
const BASE = process.env['TEST_PG'] ?? 'postgres://postgres:postgres@localhost:5432';
const DB = 'military_contract_mail_e2e';
const ENTITY = 'a1111111-1111-4111-8111-111111111111';
/** Where the outbox migration stands: the setup migrates up to it, the backfill test runs it and the later ones. */
const OUTBOX_AT = MIGRATIONS.indexOf(ContractMailOutbox1793620000000);

let pgAvailable = true;
let ds: DataSource;

/** A signed (or only offered) acceptance of the fictional legal entity, signed `day` days into 2026. */
async function offer(day: number, status: 'SIGNED' | 'PENDING' = 'SIGNED'): Promise<string> {
  const [row] = (await ds.query(
    `INSERT INTO "offer_signatures" ("legalEntityId", "termsVersion", "document", "documentSha256", "status",
       "signerName", "signerIssuer", "kepLevel", "signatureKey", "signedAt")
     VALUES ($1, '2026-11', 'Текст', 'x', $2, 'Вигаданий Директор', 'Тестовий КНЕДП', 'QUALIFIED', $3, $4)
     RETURNING "id"`,
    [ENTITY, status, status === 'SIGNED' ? `offers/${ENTITY}/d${day}.txt.p7s` : null, new Date(Date.UTC(2026, 0, day))],
  )) as { id: string }[];
  return row.id;
}

const outboxRows = () =>
  ds.query(`SELECT * FROM "contract_mail_outbox" ORDER BY "createdAt"`) as Promise<
    { offerSignatureId: string; status: string; attempts: number; createdAt: Date }[]
  >;

describe('contract mail outbox (Postgres)', () => {
  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: `${BASE}/postgres` });
    try {
      await admin.connect();
    } catch {
      pgAvailable = false;
      return;
    }
    await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
    await admin.query(`CREATE DATABASE ${DB}`);
    await admin.end();
    const options = buildDataSourceOptions({ DATABASE_URL: `${BASE}/${DB}` });
    // the schema as it was before the outbox (the later migrations run with it, below)
    const before = new DataSource({ ...options, migrations: MIGRATIONS.slice(0, OUTBOX_AT) } as never);
    await before.initialize();
    await before.runMigrations();
    await before.destroy();
    ds = new DataSource(options);
    await ds.initialize();
  });

  afterAll(async () => {
    if (!pgAvailable) return;
    await ds.destroy();
    const admin = new pg.Client({ connectionString: `${BASE}/postgres` });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
    await admin.end();
  });

  it('the outbox migration is in the list (the setup above relies on it)', () => {
    expect(OUTBOX_AT).toBeGreaterThan(0);
  });

  it('backfill: every signed offer queued once, the unsigned ones not; running it again adds nothing', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    await ds.query(
      `INSERT INTO "legal_entities" ("id", "fullName", "shortName", "edrpou") VALUES ($1, 'ТОВ «Вигадана»', 'ТОВ «Вигадана»', '12345678')`,
      [ENTITY],
    );
    const first = await offer(2);
    const second = await offer(1);
    await offer(3, 'PENDING');

    await ds.runMigrations();
    let rows = await outboxRows();
    expect(rows.map((r) => r.offerSignatureId)).toEqual([second, first]);
    expect(rows.every((r) => r.status === 'PENDING' && r.attempts === 0)).toBe(true);

    const runner = ds.createQueryRunner();
    await new ContractMailOutbox1793620000000().up(runner);
    await runner.release();
    rows = await outboxRows();
    expect(rows).toHaveLength(2);
  });

  it('one automatic letter per signature; «Надіслати ще раз» rows are allowed next to it', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const [{ offerSignatureId }] = await outboxRows();
    await expect(
      ds.query(`INSERT INTO "contract_mail_outbox" ("offerSignatureId", "legalEntityId") VALUES ($1, $2)`, [
        offerSignatureId,
        ENTITY,
      ]),
    ).rejects.toThrow(/UQ_contract_mail_outbox_auto/);
    await ds.query(
      `INSERT INTO "contract_mail_outbox" ("offerSignatureId", "legalEntityId", "requestedById") VALUES ($1, $2, $3)`,
      [offerSignatureId, ENTITY, 'b2222222-2222-4222-8222-222222222222'],
    );
    await ds.query(`DELETE FROM "contract_mail_outbox" WHERE "requestedById" IS NOT NULL`);
    await expect(
      ds.query(`UPDATE "contract_mail_outbox" SET "status" = 'LOST' WHERE "offerSignatureId" = $1`, [offerSignatureId]),
    ).rejects.toThrow(/CHK_contract_mail_outbox_status/);
  });

  it(`the daily run sends at most ${CONTRACT_MAIL_BATCH} letters, oldest first, each once`, async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    for (let day = 10; day < 10 + CONTRACT_MAIL_BATCH + 3; day++) await offer(day);
    const runner = ds.createQueryRunner();
    await new ContractMailOutbox1793620000000().up(runner);
    await runner.release();
    expect(await outboxRows()).toHaveLength(CONTRACT_MAIL_BATCH + 5);

    const send = vi.fn(async () => true);
    await ds.getRepository(BillingSettings).save({ id: 1, contractsEmails: 'contracts@example.com' });
    const service = new ContractMailService(
      ds.getRepository(ContractMailOutbox),
      ds.getRepository(OfferSignature),
      ds.getRepository(LegalEntity),
      ds.getRepository(User),
      ds.getRepository(BillingSettings),
      { configured: true, send } as unknown as MailService,
      { get: async (key: string) => Buffer.from(key) } as unknown as StorageService,
      new AuditService(ds.getRepository(AuditLog)),
    );
    expect(await service.run()).toMatchObject({ sent: CONTRACT_MAIL_BATCH, waiting: 5 });
    const sentFirst = (await outboxRows()).slice(0, CONTRACT_MAIL_BATCH);
    expect(sentFirst.every((r) => r.status === 'SENT' && r.attempts === 1)).toBe(true);
    expect(await service.run()).toMatchObject({ sent: 5, waiting: 0 });
    expect(await service.run()).toMatchObject({ sent: 0, waiting: 0 });
    expect(send).toHaveBeenCalledTimes(CONTRACT_MAIL_BATCH + 5);
  });
});
