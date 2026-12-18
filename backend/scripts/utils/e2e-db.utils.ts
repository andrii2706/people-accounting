import type { DataSource } from 'typeorm';
import type { SellerDetails } from '../../src/shared/interfaces/subscription.interface.js';
import { missingSellerFields } from '../../src/subscriptions/utils/subscription.utils.js';
import {
  E2E_ALL_CODES,
  E2E_EMAIL_DOMAIN,
  E2E_MONTHLY_PRICE,
  E2E_SELLER,
  E2E_YEARLY_PRICE,
  LOCAL_HOSTS,
} from '../constants/e2e-signup.constants.js';

/** Why the database is not a local one, or null. A Cloud SQL socket (`?host=/cloudsql/…`) is never local. */
export function notLocalDatabase(databaseUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return 'DATABASE_URL не читається';
  }
  const socketHost = url.searchParams.get('host');
  if (socketHost) return `DATABASE_URL веде на сокет ${socketHost} — лише локальна база`;
  if (!LOCAL_HOSTS.includes(url.hostname)) return `DATABASE_URL веде на ${url.hostname} — лише localhost`;
  return null;
}

/** How many rows of each kind the cleanup removed. */
export type CleanupCounts = Record<string, number>;

/**
 * Removes what earlier e2e runs left: the legal entities with the test codes and everything filed under them
 * (contract letters, invoices, subscriptions, offer signatures), the sign-up requests for the test codes, the
 * accounts with @example.test e-mails — in FK order, one transaction. Nothing else is touched.
 */
export async function cleanupE2eData(db: DataSource): Promise<CleanupCounts> {
  return db.transaction(async (m) => {
    const rows = (await m.query(`SELECT "id" FROM "legal_entities" WHERE "edrpou" = ANY($1)`, [E2E_ALL_CODES])) as {
      id: string;
    }[];
    const ids = rows.map((r) => r.id);
    const domain = `%@${E2E_EMAIL_DOMAIN}`;
    const count = async (sql: string, params: unknown[]) => {
      const [, affected] = (await m.query(sql, params)) as [unknown, number];
      return affected;
    };
    return {
      contractMail: await count(`DELETE FROM "contract_mail_outbox" WHERE "legalEntityId" = ANY($1)`, [ids]),
      invoices: await count(`DELETE FROM "invoices" WHERE "legalEntityId" = ANY($1)`, [ids]),
      subscriptions: await count(`DELETE FROM "subscriptions" WHERE "legalEntityId" = ANY($1)`, [ids]),
      offerSignatures: await count(`DELETE FROM "offer_signatures" WHERE "legalEntityId" = ANY($1)`, [ids]),
      signupRequests: await count(`DELETE FROM "signup_requests" WHERE "edrpou" = ANY($1)`, [E2E_ALL_CODES]),
      users: await count(
        `DELETE FROM "users" WHERE LOWER("email") LIKE $1 AND ("legalEntityId" = ANY($2) OR LOWER("email") LIKE 'e2e+%')`,
        [domain, ids],
      ),
      legalEntities: await count(`DELETE FROM "legal_entities" WHERE "id" = ANY($1)`, [ids]),
    };
  });
}

interface BillingRow {
  seller: Partial<SellerDetails> | null;
  monthlyPrice: string | number | null;
  yearlyPrice: string | number | null;
}

/**
 * An invoice needs the seller's requisites and the prices. When the local vendor settings lack them, fictitious
 * ones are set for the run; the returned function puts the row back exactly as it was (null — nothing changed).
 */
export async function ensureSellerForRun(db: DataSource): Promise<(() => Promise<void>) | null> {
  const [row] = (await db.query(
    `SELECT "seller", "monthlyPrice", "yearlyPrice" FROM "billing_settings" WHERE "id" = 1`,
  )) as BillingRow[];
  if (!row) throw new Error('billing_settings порожня — запустіть API хоч раз, щоб міграції створили рядок');
  const sellerMissing = missingSellerFields({ ...emptySeller(), ...(row.seller ?? {}) }).length > 0;
  if (!sellerMissing && row.monthlyPrice !== null && row.yearlyPrice !== null) return null;

  await db.query(
    `UPDATE "billing_settings" SET "seller" = $1, "monthlyPrice" = $2, "yearlyPrice" = $3 WHERE "id" = 1`,
    [
      JSON.stringify(sellerMissing ? E2E_SELLER : row.seller),
      row.monthlyPrice ?? E2E_MONTHLY_PRICE,
      row.yearlyPrice ?? E2E_YEARLY_PRICE,
    ],
  );
  return async () => {
    await db.query(
      `UPDATE "billing_settings" SET "seller" = $1, "monthlyPrice" = $2, "yearlyPrice" = $3 WHERE "id" = 1`,
      [row.seller === null ? null : JSON.stringify(row.seller), row.monthlyPrice, row.yearlyPrice],
    );
  };
}

function emptySeller(): SellerDetails {
  return { ...E2E_SELLER, name: '', code: '', address: '', iban: '', bank: '' };
}

/** One row as an object, or null. */
export async function one<T>(db: DataSource, sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = (await db.query(sql, params)) as T[];
  return rows[0] ?? null;
}
