import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wire } from '../../../test/wiring.js';
import { LegalEntity } from '../../legal-entities/legal-entity.entity.js';
import type { NotificationsService } from '../../notifications/notifications.service.js';
import type { AuthUser } from '../../shared/interfaces/auth.interface.js';
import type { StatementRow } from '../../shared/interfaces/subscription.interface.js';
import { User } from '../../users/user.entity.js';
import { BankSyncRun } from '../bank-sync-run.entity.js';
import { BankTransaction } from '../bank-transaction.entity.js';
import { BillingSettings } from '../billing-settings.entity.js';
import { Invoice } from '../invoice.entity.js';
import { Subscription } from '../subscription.entity.js';
import type { SubscriptionGateService } from '../subscription-gate.service.js';
import { SubscriptionsService } from '../subscriptions.service.js';
import { BankService } from './bank.service.js';

/** Fictional: the seller, the legal entity, its head. */
const IBAN = 'UA213223130000026007233566001';
const DIRECTOR = {
  id: 'u-dir',
  email: 'boss@example.com',
  fullName: 'Керівник Тестовий',
  role: 'DIRECTOR',
  legalEntityId: 'le1',
} as AuthUser;
const VENDOR = { id: 'u-v', email: 'vendor@example.com', fullName: 'Постачальник', role: 'VENDOR' } as AuthUser;

let w: ReturnType<typeof wire>;
let billing: SubscriptionsService;
let bank: BankService;
let sendTo: ReturnType<typeof vi.fn>;
const invoices = () => w.db.getRepository<Invoice>(Invoice);
const txs = () => w.db.getRepository<BankTransaction>(BankTransaction);

const row = (over: Partial<StatementRow>): StatementRow => ({
  bookedOn: '2026-12-01',
  amount: 500,
  payerName: 'ТОВ «Вигадана компанія»',
  payerCode: '12345678',
  payerIban: 'UA903052990000026007016204512',
  recipientIban: IBAN,
  recipientCode: '',
  purpose: '',
  docNumber: '1',
  ...over,
});

beforeEach(async () => {
  w = wire();
  w.db.getRepository<LegalEntity>(LegalEntity).rows[0].billingRequired = true;
  w.db.getRepository(User).seed({
    id: 'u-dir',
    email: 'boss@example.com',
    fullName: 'Керівник Тестовий',
    role: 'DIRECTOR',
    legalEntityId: 'le1',
    isActive: true,
    createdAt: new Date('2026-11-01'),
  } as never);
  invoices().qb({ getRawOne: () => ({ max: Math.max(0, ...invoices().rows.map((i) => i.sequence ?? 0)) }) });
  sendTo = vi.fn(async () => true);
  billing = new SubscriptionsService(
    w.db.getRepository(Subscription) as never,
    invoices() as never,
    w.db.getRepository(BillingSettings) as never,
    w.db.getRepository(LegalEntity) as never,
    w.db.getRepository(User) as never,
    w.db.dataSource as never,
    { forget: vi.fn() } as unknown as SubscriptionGateService,
    w.audit,
    { sendTo } as unknown as NotificationsService,
  );
  bank = new BankService(
    txs() as never,
    w.db.getRepository(BankSyncRun) as never,
    invoices() as never,
    w.db.getRepository(LegalEntity) as never,
    billing,
    w.audit,
  );
  await billing.updateSettings(
    {
      seller: {
        name: 'ФОП Вигаданий Постачальник',
        code: '1234567890',
        ipn: '',
        address: 'м. Тестове, вул. Уявна, 9',
        iban: IBAN,
        bank: 'АТ «Тестовий банк»',
        phone: '',
        email: '',
        taxNote: '',
        vatPayer: false,
      },
      monthlyPrice: 500,
      yearlyPrice: 5000,
      enterpriseText: '',
      serviceName: '',
      invoicePrefix: 'ВО',
      dueDays: 5,
      trialDays: 14,
    } as never,
    VENDOR,
  );
});

describe('BankService: оплати з виписки банку', () => {
  it('платіж із номером рахунку оплачує його; повторне читання нічого не додає', async () => {
    const view = await billing.choosePlan(DIRECTOR, 'MONTHLY');
    const inv = view.invoices[0]!;
    // the invoice came to the heads by mail with its .docx
    expect(
      sendTo.mock.calls.some((c) => (c[3] as { filename?: string } | undefined)?.filename?.endsWith('.docx')),
    ).toBe(true);
    const r = await bank.importRows([row({ purpose: `Оплата за рахунком № ${inv.number}` })], 'api');
    expect(r).toMatchObject({ added: 1, matched: 1 });
    const paid = invoices().rows.find((i) => i.id === inv.id)!;
    expect(paid).toMatchObject({ status: 'PAID', paidHow: 'bank', paidAt: '2026-12-01' });
    const again = await bank.importRows([row({ purpose: `Оплата за рахунком № ${inv.number}` })], 'api');
    expect(again).toMatchObject({ added: 0, duplicates: 1 });
  });

  it('без рахунку: «за рік» від юрособи, що платить тут — рахунок на 12 місяців одразу оплачено', async () => {
    const r = await bank.importRows([row({ amount: 5000, purpose: 'Оплата доступу до ПЗ за рік' })], 'api');
    expect(r).toMatchObject({ matched: 1 });
    const inv = invoices().rows[0]!;
    expect(inv).toMatchObject({ plan: 'YEARLY', status: 'PAID', paidHow: 'bank', total: 5000 });
  });

  it('оплата порталу чи іншого модуля — не наша; невідомий платник — пропущено; незрозуміле — чекає', async () => {
    const r = await bank.importRows(
      [
        row({ purpose: 'Оплата за рахунком ОП-2026-00012', amount: 1200 }),
        row({ payerCode: '99999999', purpose: 'за послуги', amount: 300 }),
        row({ purpose: 'за послуги', amount: 777, docNumber: '9' }),
      ],
      'api',
    );
    expect(r).toMatchObject({ skipped: 2, added: 1, unmatched: 1 });
    const tx = txs().rows[0]!;
    expect(tx.status).toBe('UNMATCHED');
    // the vendor ties it: one month
    const linked = await bank.link(tx.id, { legalEntityId: 'le1', months: 1 }, VENDOR);
    expect(linked.status).toBe('MATCHED');
    expect(invoices().rows.some((i) => i.total === 777 && i.status === 'PAID')).toBe(true);
  });
});
