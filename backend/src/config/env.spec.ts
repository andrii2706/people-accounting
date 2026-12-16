import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../test/fake-db.js';
import { BillingStatusEntity } from '../billing/billing-status.entity.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { Subscription } from '../subscriptions/subscription.entity.js';
import { User } from '../users/user.entity.js';
import { loadEnv } from './env.js';

// an explicit environment — loadEnv() of process.env is cached for the whole process
const dev = { ...process.env, NODE_ENV: 'development' } as NodeJS.ProcessEnv;

afterEach(() => vi.unstubAllEnvs());

describe('оплата: у production завжди, локально — лише на прохання', () => {
  it('локально (development) не перевіряється, ENFORCE_PAYMENT=true — перевіряється', () => {
    expect(loadEnv(dev).enforcePayment).toBe(false);
    expect(loadEnv({ ...dev, ENFORCE_PAYMENT: 'true' }).enforcePayment).toBe(true);
    expect(loadEnv({ ...process.env, NODE_ENV: 'test' }).enforcePayment).toBe(true);
  });

  it('на Cloud Run (K_SERVICE) вимкнути не можна, навіть ENFORCE_PAYMENT=false', () => {
    expect(loadEnv({ ...dev, K_SERVICE: 'oblik-api', ENFORCE_PAYMENT: 'false' }).enforcePayment).toBe(true);
  });

  it('локально ні тариф, ні борг модуль не закривають', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.resetModules();
    const { SubscriptionGateService } = await import('../subscriptions/subscription-gate.service.js');
    const { BillingService } = await import('../billing/billing.service.js');
    const db = new FakeDb();
    db.getRepository(LegalEntity).seed({ id: 'le1', billingRequired: true } as never);
    db.getRepository(BillingStatusEntity).seed({
      id: 1,
      hasDebt: true,
      debtSetAt: new Date(),
      paymentContact: '',
    } as never);
    const gate = new SubscriptionGateService(
      db.getRepository(LegalEntity) as never,
      db.getRepository(Subscription) as never,
    );
    expect(await gate.gate('le1')).toBe('OK');
    const billing = new BillingService(db.getRepository(BillingStatusEntity) as never, db.getRepository(User) as never);
    expect(await billing.loginGate({ id: 'u1', role: 'HR', debtGraceUsedAt: new Date() } as never)).toBe('ok');
    expect((await billing.sessionGate({ role: 'HR', debtGraceUsedAt: new Date() } as never, 0)).gate).toBe('ok');
  });
});

describe('DB_POOL_MAX: з’єднань з базою на один процес', () => {
  it('без змінної — 10 (як у pg)', () => {
    expect(loadEnv(dev).dbPoolMax).toBe(10);
    expect(loadEnv({ ...dev, DB_POOL_MAX: '' }).dbPoolMax).toBe(10);
  });

  it('читається зі змінної', () => {
    expect(loadEnv({ ...dev, DB_POOL_MAX: '4' }).dbPoolMax).toBe(4);
  });

  it.each(['0', '21', '2.5', 'abc', '-1'])('%s — помилка при старті', (value) => {
    expect(() => loadEnv({ ...dev, DB_POOL_MAX: value })).toThrow(/DB_POOL_MAX/);
  });
});
