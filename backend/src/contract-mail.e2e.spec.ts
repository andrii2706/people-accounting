import 'reflect-metadata';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditService } from './audit/audit.service.js';
import { buildDataSourceOptions } from './database/data-source.js';
import { MIGRATIONS } from './database/migrations/index.js';
import { ContractMailOutbox1793620000000 } from './database/migrations/1793620000000-ContractMailOutbox.js';
import { ContractMailKinds1793640000000 } from './database/migrations/1793640000000-ContractMailKinds.js';
import { AuditLog } from './employees/entities/audit-log.entity.js';
import { LegalEntity } from './legal-entities/legal-entity.entity.js';
import type { MailService } from './notifications/mail.service.js';
import type { StorageService } from './storage/storage.service.js';
import { BillingSettings } from './subscriptions/billing-settings.entity.js';
import { ContractMailOutbox } from './subscriptions/contract-mail-outbox.entity.js';
import { ContractMailService } from './subscriptions/contract-mail.service.js';
import { OfferSignature } from './subscriptions/offer-signature.entity.js';
import { CONTRACT_MAIL_BATCH } from './subscriptions/subscriptions.constants.js';
import { SignupRequest } from './signup/signup-request.entity.js';
import { ServiceContract } from './subscriptions/service-contract.entity.js';
import { HeadSignerService } from './subscriptions/head-signer.service.js';
import { ServiceContractService } from './subscriptions/service-contract.service.js';
import { User } from './users/user.entity.js';

/**
 * The outbox of signed documents on a real database: the migration queues every offer signed before it once (and
 * only once when it runs again); the kinds migration keeps those rows as OFFER letters and runs down and up again;
 * one automatic letter per (kind, document), the daily run sends at most 20 a time.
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
    { sourceId: string; kind: string; status: string; attempts: number; createdAt: Date }[]
  >;

/** Runs one migration on its own (up or down). */
async function migrate(
  migration: { up: (q: never) => Promise<void>; down: (q: never) => Promise<void> },
  way: 'up' | 'down',
) {
  const runner = ds.createQueryRunner();
  await migration[way](runner as never);
  await runner.release();
}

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

    await migrate(new ContractMailOutbox1793620000000(), 'up');
    await migrate(new ContractMailOutbox1793620000000(), 'up');
    const before = (await ds.query(`SELECT "offerSignatureId" FROM "contract_mail_outbox" ORDER BY "createdAt"`)) as {
      offerSignatureId: string;
    }[];
    expect(before.map((r) => r.offerSignatureId)).toEqual([second, first]);

    // every later migration (the kinds one among them): the letters already queued are OFFER letters
    await ds.runMigrations();
    const rows = await outboxRows();
    expect(rows.map((r) => [r.kind, r.sourceId])).toEqual([
      ['OFFER', second],
      ['OFFER', first],
    ]);
    expect(rows.every((r) => r.status === 'PENDING' && r.attempts === 0)).toBe(true);
  });

  it('the kinds migration runs down (other kinds dropped, offerSignatureId back) and up again', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    await ds.query(
      `INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId") VALUES ('SIGNUP', $1, $2)`,
      ['c3333333-3333-4333-8333-333333333333', ENTITY],
    );
    // a letter of an offer that is gone (its legal entity deleted): no FK keeps it out any more
    await ds.query(
      `INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId") VALUES ('OFFER', $1, $2)`,
      ['d4444444-4444-4444-8444-444444444444', ENTITY],
    );
    await migrate(new ContractMailKinds1793640000000(), 'down');
    const down = (await ds.query(`SELECT "offerSignatureId" FROM "contract_mail_outbox"`)) as unknown[];
    expect(down).toHaveLength(2);
    await migrate(new ContractMailKinds1793640000000(), 'up');
    expect((await outboxRows()).map((r) => r.kind)).toEqual(['OFFER', 'OFFER']);
    await expect(
      ds.query(`INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId") VALUES ('OTHER', $1, $2)`, [
        'c3333333-3333-4333-8333-333333333333',
        ENTITY,
      ]),
    ).rejects.toThrow(/CHK_contract_mail_outbox_kind/);
  });

  it('one automatic letter per (kind, document); «Надіслати ще раз» rows are allowed next to it', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    const [{ sourceId }] = await outboxRows();
    await expect(
      ds.query(`INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId") VALUES ('OFFER', $1, $2)`, [
        sourceId,
        ENTITY,
      ]),
    ).rejects.toThrow(/UQ_contract_mail_outbox_auto/);
    // the same id under another kind is another document
    await ds.query(
      `INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId") VALUES ('SIGNUP', $1, $2)`,
      [sourceId, ENTITY],
    );
    await ds.query(
      `INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId", "requestedById") VALUES ('OFFER', $1, $2, $3)`,
      [sourceId, ENTITY, 'b2222222-2222-4222-8222-222222222222'],
    );
    await ds.query(`DELETE FROM "contract_mail_outbox" WHERE "requestedById" IS NOT NULL OR "kind" <> 'OFFER'`);
    await expect(
      ds.query(`UPDATE "contract_mail_outbox" SET "status" = 'LOST' WHERE "sourceId" = $1`, [sourceId]),
    ).rejects.toThrow(/CHK_contract_mail_outbox_status/);
  });

  it(`the daily run sends at most ${CONTRACT_MAIL_BATCH} letters, oldest first, each once`, async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    // signed now: queued as the signing does (the backfill was for the offers signed before the outbox)
    for (let day = 10; day < 10 + CONTRACT_MAIL_BATCH + 3; day++) {
      await ds.query(
        `INSERT INTO "contract_mail_outbox" ("kind", "sourceId", "legalEntityId", "createdAt") VALUES ('OFFER', $1, $2, $3)`,
        [await offer(day), ENTITY, new Date(Date.UTC(2026, 0, day))],
      );
    }
    expect(await outboxRows()).toHaveLength(CONTRACT_MAIL_BATCH + 5);

    const send = vi.fn(async () => true);
    await ds.getRepository(BillingSettings).save({ id: 1, contractsEmails: 'contracts@example.com' });
    const service = new ContractMailService(
      ds.getRepository(ContractMailOutbox),
      ds.getRepository(OfferSignature),
      ds.getRepository(SignupRequest),
      ds.getRepository(ServiceContract),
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

  it('a service contract whose completion failed is not left with both signatures: the upload can be repeated', async (ctx) => {
    if (!pgAvailable) return ctx.skip();
    await ds.query(`UPDATE "legal_entities" SET "headName" = 'Директор ВИГАДАНИЙ' WHERE "id" = $1`, [ENTITY]);
    await ds.getRepository(BillingSettings).save({
      id: 1,
      contractsEmails: 'contracts@example.com',
      seller: { code: '87654321', signerName: 'Постачальник ВИГАДАНИЙ' },
    } as never);
    const files = new Map<string, Buffer>();
    const storage = {
      put: async (key: string, data: Buffer) => {
        if (files.has(key)) throw new Error('EEXIST');
        files.set(key, data);
      },
      get: async (key: string) => files.get(key) ?? Promise.reject(new Error('ENOENT')),
    } as unknown as StorageService;
    const pdf = Buffer.from('%PDF-1.7\nДоговір\n%%EOF\n');
    const names: Record<string, string> = {
      '01': 'Вигаданий Директор Тестович',
      '02': 'Вигаданий Постачальник Петрович',
    };
    const kep = {
      verify: async (_doc: Buffer, sig: Buffer) => ({
        signer: {
          fullName: names[sig.toString('hex')],
          edrpou: '',
          drfoMasked: '',
          issuer: 'КНЕДП',
          serial: '1',
          signedAt: null,
        },
        level: 'QUALIFIED',
        der: sig,
      }),
    };
    const audit = new AuditService(ds.getRepository(AuditLog));
    const mail = new ContractMailService(
      ds.getRepository(ContractMailOutbox),
      ds.getRepository(OfferSignature),
      ds.getRepository(SignupRequest),
      ds.getRepository(ServiceContract),
      ds.getRepository(LegalEntity),
      ds.getRepository(User),
      ds.getRepository(BillingSettings),
      { configured: false, send: vi.fn() } as unknown as MailService,
      storage,
      audit,
    );
    const heads = new HeadSignerService({} as never);
    (heads as unknown as { env: object }).env = {
      ...(heads as unknown as { env: object }).env,
      companyRegistryUrl: '',
    };
    const service = new ServiceContractService(
      ds.getRepository(ServiceContract),
      ds.getRepository(LegalEntity),
      ds.getRepository(BillingSettings),
      kep as never,
      heads,
      storage,
      audit,
      { assertSafe: async () => undefined } as never,
      mail,
      { forget: () => undefined } as never,
    );
    const by = { id: 'b2222222-2222-4222-8222-222222222222', role: 'VENDOR' } as never;
    const { id } = await service.create(
      { legalEntityId: ENTITY, number: '12/2026', date: '2026-12-18' },
      { buffer: pdf, originalname: 'dohovir.pdf' },
      by,
    );
    await service.addSignature(id, 'customer', { buffer: Buffer.from([1]), originalname: 'c.p7s' }, by);
    const enqueue = vi.spyOn(mail, 'enqueue').mockRejectedValueOnce(new Error('connection lost'));
    await expect(
      service.addSignature(id, 'vendor', { buffer: Buffer.from([2]), originalname: 'v.p7s' }, by),
    ).rejects.toThrow('connection lost');
    const [half] = (await ds.query(`SELECT "status", "vendorSignatureKey" FROM "service_contracts" WHERE "id" = $1`, [
      id,
    ])) as { status: string; vendorSignatureKey: string | null }[];
    expect(half).toEqual({ status: 'DRAFT', vendorSignatureKey: null });

    enqueue.mockRestore();
    const done = await service.addSignature(id, 'vendor', { buffer: Buffer.from([2]), originalname: 'v.p7s' }, by);
    expect(done.status).toBe('SIGNED');
    const [entity] = (await ds.query(`SELECT "contractBasis" FROM "legal_entities" WHERE "id" = $1`, [ENTITY])) as {
      contractBasis: string;
    }[];
    expect(entity.contractBasis).toBe('CONTRACT');
    const letters = (await ds.query(
      `SELECT 1 FROM "contract_mail_outbox" WHERE "kind" = 'CONTRACT' AND "sourceId" = $1`,
      [id],
    )) as unknown[];
    expect(letters).toHaveLength(1);
  });
});
