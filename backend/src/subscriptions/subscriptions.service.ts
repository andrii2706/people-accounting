import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, type Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { addDays, daysBetween, formatUa, todayIso, yearOf } from '../common/utils/dates.utils.js';
import { loadEnv } from '../config/env.js';
import { bankSourceOf } from './bank/bank-sources.js';
import { amountInWords, money } from './utils/amount-words.utils.js';
import { buildInvoice } from '../documents/invoice.builder.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type {
  BillingSettingsView,
  BuyerDetails,
  InvoiceDetail,
  InvoiceView,
  PaymentView,
  PlanCode,
  PlanOffer,
  SellerDetails,
  SubscriptionView,
  TermsDocument,
  VendorEntityRow,
  VendorSubscriptionRow,
} from '../shared/interfaces/subscription.interface.js';
import { User } from '../users/user.entity.js';
import { BankTransaction } from './bank-transaction.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { Invoice } from './invoice.entity.js';
import { Subscription } from './subscription.entity.js';
import { SubscriptionGateService } from './subscription-gate.service.js';
import {
  BILLING_RECIPIENTS,
  BILLING_SETTINGS_ID,
  DEFAULT_DUE_DAYS,
  DEFAULT_INVOICE_PREFIX,
  DEFAULT_SERVICE_NAME,
  DEFAULT_TRIAL_DAYS,
  EMPTY_SELLER,
  PLAN_CODES,
  PLAN_DESCRIPTIONS,
  PLAN_LABELS,
  PAYMENT_VIEWERS,
  PAYMENTS_SHOWN,
  PLAN_MONTHS,
  RENEW_DAYS,
  PLAN_PERIODS,
  SUBSCRIPTION_MANAGERS,
} from './subscriptions.constants.js';
import type { BillingSettingsDto, VendorInvoiceDto } from './subscriptions.dto.js';
import { TERMS_INTRO, TERMS_SECTIONS, TERMS_TITLE, TERMS_VERSION } from './terms.constants.js';
import {
  daysLeft,
  invoiceNumber,
  missingSellerFields,
  nextPeriod,
  paidUntilAfter,
  paymentStatus,
  subscriptionState,
  vatSplit,
} from './utils/subscription.utils.js';
import { parseEmailList } from './utils/contract-mail.utils.js';

const ENTITY_NOT_FOUND = 'Юридичну особу не знайдено';

/**
 * Subscriptions of the legal entities that signed up themselves: the plan, the free period, the invoices.
 * The client chooses a plan and gets an invoice; the vendor sets the prices and the requisites and marks the
 * invoices paid — that extends the access.
 */
@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);
  private readonly env = loadEnv();

  constructor(
    @InjectRepository(Subscription) private readonly subs: Repository<Subscription>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(BillingSettings) private readonly settingsRepo: Repository<BillingSettings>,
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly gate: SubscriptionGateService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────── settings of the vendor ─────────────

  private async settingsRow(): Promise<BillingSettings> {
    const found = await this.settingsRepo.findOneBy({ id: BILLING_SETTINGS_ID });
    return (
      found ??
      this.settingsRepo.save(
        this.settingsRepo.create({
          id: BILLING_SETTINGS_ID,
          serviceName: DEFAULT_SERVICE_NAME,
          invoicePrefix: DEFAULT_INVOICE_PREFIX,
          dueDays: DEFAULT_DUE_DAYS,
          trialDays: DEFAULT_TRIAL_DAYS,
        }),
      )
    );
  }

  private toSettingsView(row: BillingSettings): BillingSettingsView {
    const seller: SellerDetails = { ...EMPTY_SELLER, ...(row.seller ?? {}) };
    return {
      seller,
      monthlyPrice: row.monthlyPrice,
      yearlyPrice: row.yearlyPrice,
      enterpriseText: row.enterpriseText,
      serviceName: row.serviceName || DEFAULT_SERVICE_NAME,
      invoicePrefix: row.invoicePrefix,
      dueDays: row.dueDays,
      trialDays: row.trialDays,
      contractsEmails: row.contractsEmails ?? '',
      ready: missingSellerFields(seller).length === 0,
    };
  }

  async settings(): Promise<BillingSettingsView> {
    return this.toSettingsView(await this.settingsRow());
  }

  async updateSettings(dto: BillingSettingsDto, by: AuthUser): Promise<BillingSettingsView> {
    const row = await this.settingsRow();
    row.seller = { ...dto.seller, iban: dto.seller.iban.replace(/\s/g, '').toUpperCase() };
    row.monthlyPrice = dto.monthlyPrice;
    row.yearlyPrice = dto.yearlyPrice;
    row.enterpriseText = dto.enterpriseText.trim();
    row.serviceName = dto.serviceName.trim() || DEFAULT_SERVICE_NAME;
    row.invoicePrefix = dto.invoicePrefix.trim();
    row.dueDays = dto.dueDays;
    row.trialDays = dto.trialDays;
    if (dto.contractsEmails !== undefined) row.contractsEmails = parseEmailList(dto.contractsEmails).join(', ');
    row.updatedBy = by.email;
    await this.settingsRepo.save(row);
    await this.audit.log('billing-settings', null, 'UPDATE', {}, by);
    return this.toSettingsView(row);
  }

  private plans(view: BillingSettingsView): PlanOffer[] {
    const price: Record<PlanCode, number | null> = {
      MONTHLY: view.monthlyPrice,
      YEARLY: view.yearlyPrice,
      ENTERPRISE: null,
    };
    return PLAN_CODES.map((plan) => ({
      plan,
      label: PLAN_LABELS[plan],
      price: price[plan],
      period: PLAN_PERIODS[plan],
      description: plan === 'ENTERPRISE' && view.enterpriseText ? view.enterpriseText : PLAN_DESCRIPTIONS[plan],
    }));
  }

  // ───────────── the agreement ─────────────

  async terms(): Promise<TermsDocument> {
    const { seller } = await this.settings();
    return {
      version: TERMS_VERSION,
      title: TERMS_TITLE,
      intro: TERMS_INTRO.replace('{seller}', seller.name || 'Виконавець'),
      sections: TERMS_SECTIONS,
      seller,
    };
  }

  // ───────────── the client ─────────────

  private async entityOf(user: AuthUser): Promise<LegalEntity | null> {
    return user.legalEntityId ? this.entities.findOneBy({ id: user.legalEntityId }) : null;
  }

  toInvoiceView(i: Invoice): InvoiceView {
    const today = todayIso();
    return {
      id: i.id,
      number: i.number,
      plan: i.plan,
      periodFrom: i.periodFrom,
      periodTo: i.periodTo,
      issuedAt: i.issuedAt,
      dueDate: i.dueDate,
      total: i.total,
      vatAmount: i.vatAmount,
      status: i.status,
      paidAt: i.paidAt,
      overdue: i.status === 'ISSUED' && i.dueDate < today,
      paidHow: i.paidHow ?? null,
      sentAt: i.sentAt?.toISOString() ?? null,
      legalEntityId: i.legalEntityId,
      buyerName: i.buyer?.name ?? '',
    };
  }

  /** The payment orders of the legal entity tied to its invoices (the statement of the bank), the newest first. */
  private async paymentsOf(legalEntityId: string, invoiceId?: string): Promise<PaymentView[]> {
    const rows = await this.dataSource.getRepository(BankTransaction).find({
      where: { legalEntityId, status: 'MATCHED', ...(invoiceId ? { invoiceId } : {}) },
      order: { bookedOn: 'DESC', createdAt: 'DESC' },
      take: PAYMENTS_SHOWN,
    });
    const ids = [...new Set(rows.map((r) => r.invoiceId).filter((x): x is string => !!x))];
    const numbers = new Map(
      (ids.length ? await this.invoices.find({ where: { id: In(ids) }, select: { id: true, number: true } }) : []).map(
        (i) => [i.id, i.number],
      ),
    );
    return rows.map((r) => ({
      id: r.id,
      bookedOn: r.bookedOn,
      amount: r.amount,
      docNumber: r.docNumber,
      purpose: r.purpose,
      invoiceId: r.invoiceId,
      invoiceNumber: r.invoiceId ? (numbers.get(r.invoiceId) ?? null) : null,
      source: r.source,
    }));
  }

  /**
   * What the client sees on the payment page. The invoices and the payment orders — to those who pay
   * (PAYMENT_VIEWERS: the heads, the accountant); HR sees only the state of the access and whom to ask.
   */
  async view(user: AuthUser): Promise<SubscriptionView> {
    const today = todayIso();
    const [entity, settings] = await Promise.all([this.entityOf(user), this.settings()]);
    const sub = entity ? await this.subs.findOneBy({ legalEntityId: entity.id }) : null;
    const canSeePayments = !!entity && PAYMENT_VIEWERS.includes(user.role);
    const invoices =
      sub && canSeePayments
        ? await this.invoices.find({ where: { subscriptionId: sub.id }, order: { issuedAt: 'DESC', sequence: 'DESC' } })
        : [];
    const state = subscriptionState(sub, today);
    const views = invoices.map((i) => this.toInvoiceView(i));
    return {
      required: !!entity?.billingRequired,
      state,
      plan: sub?.plan ?? null,
      trialUntil: sub?.trialUntil ?? null,
      paidUntil: sub?.paidUntil ?? null,
      daysLeft: daysLeft(sub, today),
      enterpriseRequestedAt: sub?.enterpriseRequestedAt?.toISOString() ?? null,
      plans: canSeePayments ? this.plans(settings) : [],
      invoices: views,
      canManage: SUBSCRIPTION_MANAGERS.includes(user.role) && !!entity?.billingRequired,
      canSeePayments,
      // HR is told only the state of the access (no invoices — no «очікує оплати» from them)
      paymentStatus: canSeePayments ? paymentStatus(state, views) : state === 'EXPIRED' ? 'OVERDUE' : 'NONE',
      payments: canSeePayments && entity ? await this.paymentsOf(entity.id) : [],
      sellerReady: settings.ready,
      bankAuto: !!bankSourceOf(this.env),
    };
  }

  private assertManager(user: AuthUser, entity: LegalEntity | null): asserts entity is LegalEntity {
    if (!entity) throw new ForbiddenException('Спершу додайте свою юридичну особу');
    if (!entity.billingRequired) {
      throw new BadRequestException('Ваша юридична особа працює за окремим договором — тариф обирати не потрібно');
    }
    if (!SUBSCRIPTION_MANAGERS.includes(user.role)) {
      throw new ForbiddenException('Тариф обирає керівник або адміністратор юрособи');
    }
  }

  /**
   * The plan of the legal entity. The free period counts from the sign-up of its director. MONTHLY / YEARLY —
   * an invoice for the next period at once (the previous unpaid one is cancelled); ENTERPRISE — a request
   * to the vendor, who agrees the terms and issues the invoice himself.
   */
  async choosePlan(user: AuthUser, plan: PlanCode, note = ''): Promise<SubscriptionView> {
    const entity = await this.entityOf(user);
    this.assertManager(user, entity);
    const settings = await this.settings();
    if (plan !== 'ENTERPRISE' && (plan === 'MONTHLY' ? settings.monthlyPrice : settings.yearlyPrice) === null) {
      throw new BadRequestException('Цей тариф ще не доступний — оберіть інший або зверніться до постачальника');
    }

    let sub = await this.subs.findOneBy({ legalEntityId: entity.id });
    if (!sub) {
      const owner = await this.users.findOneBy({ id: user.id });
      const registered = (owner?.createdAt ?? new Date()).toISOString().slice(0, 10);
      sub = this.subs.create({
        legalEntityId: entity.id,
        ownerUserId: user.id,
        plan,
        trialUntil: addDays(registered, Math.max(0, settings.trialDays - 1)),
        paidUntil: null,
      });
    }
    const before = sub.plan;
    sub.plan = plan;
    if (plan === 'ENTERPRISE') {
      sub.enterpriseRequestedAt = new Date();
      sub.enterpriseNote = note.trim();
    }
    sub = await this.subs.save(sub);
    this.gate.forget(entity.id);
    await this.audit.log('subscription', sub.id, 'UPDATE', { plan: [before === plan ? null : before, plan] }, user);

    if (plan === 'ENTERPRISE') {
      await this.notifyVendor(
        `Заявка Enterprise: ${entity.shortName || entity.fullName}`,
        [
          `Юрособа: ${entity.fullName} (ЄДРПОУ ${entity.edrpou})`,
          `Хто: ${user.fullName}, ${user.email}`,
          note.trim() ? `Побажання: ${note.trim()}` : '',
          `Пробний період до ${formatUa(sub.trialUntil)}. Погодьте умови й виставте рахунок у розділі «Підписки».`,
        ]
          .filter(Boolean)
          .join('\n'),
      );
    } else if (settings.ready) {
      await this.invoices.update({ subscriptionId: sub.id, status: 'ISSUED' }, { status: 'CANCELLED' });
      await this.issue(sub, entity, plan, PLAN_MONTHS[plan], this.requiredPrice(settings, plan), user);
    }
    return this.view(user);
  }

  private requiredPrice(settings: BillingSettingsView, plan: Exclude<PlanCode, 'ENTERPRISE'>): number {
    const price = plan === 'MONTHLY' ? settings.monthlyPrice : settings.yearlyPrice;
    if (price === null) throw new BadRequestException('Ціну тарифу ще не встановлено');
    return price;
  }

  /** An invoice for the next period of the current plan; an unpaid one already issued is returned instead. */
  async renew(user: AuthUser): Promise<InvoiceView> {
    const entity = await this.entityOf(user);
    this.assertManager(user, entity);
    const sub = await this.subs.findOneBy({ legalEntityId: entity.id });
    if (!sub) throw new BadRequestException('Спершу оберіть тариф');
    if (sub.plan === 'ENTERPRISE') {
      throw new BadRequestException('Рахунок за тарифом Enterprise виставляє постачальник після погодження умов');
    }
    const open = await this.invoices.findOne({ where: { subscriptionId: sub.id, status: 'ISSUED' } });
    if (open) return this.toInvoiceView(open);
    const settings = await this.settings();
    if (!settings.ready)
      throw new BadRequestException('Постачальник ще не заповнив реквізити — рахунок буде доступний згодом');
    return this.toInvoiceView(
      await this.issue(sub, entity, sub.plan, PLAN_MONTHS[sub.plan], this.requiredPrice(settings, sub.plan), user),
    );
  }

  /**
   * An invoice the user may see: of his own legal entity for those who pay (the heads, the accountant), any for the
   * main administrator and the vendor; another one is «not found».
   */
  private async visibleInvoice(id: string, user: AuthUser): Promise<Invoice> {
    const inv = await this.invoices.findOneBy({ id });
    const own =
      !!inv && !!user.legalEntityId && user.legalEntityId === inv.legalEntityId && PAYMENT_VIEWERS.includes(user.role);
    if (!inv || !(own || user.role === 'ADMIN' || user.role === 'VENDOR')) {
      throw new NotFoundException('Рахунок не знайдено');
    }
    return inv;
  }

  /** The .docx of an invoice: those who pay in its legal entity, the main administrator and the vendor. */
  async invoiceFile(id: string, user: AuthUser) {
    const inv = await this.visibleInvoice(id, user);
    return { buffer: await buildInvoice(inv), filename: `Рахунок ${inv.number}.docx` };
  }

  /** One invoice to print / save as PDF, with the payment orders that paid it. */
  async invoiceDetail(id: string, user: AuthUser): Promise<InvoiceDetail> {
    const inv = await this.visibleInvoice(id, user);
    return {
      ...this.toInvoiceView(inv),
      description: inv.description,
      net: inv.net,
      totalInWords: amountInWords(inv.total),
      seller: { ...EMPTY_SELLER, ...inv.seller },
      buyer: inv.buyer,
      payments: inv.legalEntityId ? await this.paymentsOf(inv.legalEntityId, inv.id) : [],
    };
  }

  // ───────────── the vendor ─────────────

  async list(): Promise<VendorSubscriptionRow[]> {
    const today = todayIso();
    const subs = await this.subs.find({ order: { createdAt: 'DESC' } });
    const entityIds = subs.map((s) => s.legalEntityId);
    const ownerIds = subs.map((s) => s.ownerUserId).filter((x): x is string => !!x);
    const [entities, owners, unpaid] = await Promise.all([
      entityIds.length ? this.entities.findBy({ id: In(entityIds) }) : [],
      ownerIds.length ? this.users.findBy({ id: In(ownerIds) }) : [],
      this.invoices
        .createQueryBuilder('i')
        .select('i.subscriptionId', 'subscriptionId')
        .addSelect('COUNT(*)', 'count')
        .where(`i.status = 'ISSUED'`)
        .groupBy('i.subscriptionId')
        .getRawMany<{ subscriptionId: string; count: string }>(),
    ]);
    const entityById = new Map(entities.map((e) => [e.id, e]));
    const ownerById = new Map(owners.map((u) => [u.id, u]));
    const unpaidBySub = new Map(unpaid.map((r) => [r.subscriptionId, Number(r.count)]));
    return subs.map((s) => {
      const e = entityById.get(s.legalEntityId);
      const o = s.ownerUserId ? ownerById.get(s.ownerUserId) : undefined;
      return {
        id: s.id,
        legalEntityId: s.legalEntityId,
        entityName: e ? e.shortName || e.fullName : '—',
        entityCode: e?.edrpou ?? '',
        ownerName: o?.fullName ?? '',
        ownerEmail: o?.email ?? '',
        plan: s.plan,
        state: subscriptionState(s, today),
        trialUntil: s.trialUntil,
        paidUntil: s.paidUntil,
        enterpriseRequestedAt: s.enterpriseRequestedAt?.toISOString() ?? null,
        enterpriseNote: s.enterpriseNote,
        unpaidInvoices: unpaidBySub.get(s.id) ?? 0,
        createdAt: s.createdAt.toISOString(),
        billingRequired: !!e?.billingRequired,
      };
    });
  }

  async vendorInvoices(subscriptionId?: string): Promise<InvoiceView[]> {
    const rows = await this.invoices.find({
      where: subscriptionId ? { subscriptionId } : {},
      order: { issuedAt: 'DESC', sequence: 'DESC' },
      take: 500,
    });
    return rows.map((i) => this.toInvoiceView(i));
  }

  private async subscription(id: string): Promise<Subscription> {
    const sub = await this.subs.findOneBy({ id });
    if (!sub) throw new NotFoundException('Підписку не знайдено');
    return sub;
  }

  /** Every legal entity with its switch «оплата в модулі» — the vendor chooses whom to bill here. */
  async vendorEntities(): Promise<VendorEntityRow[]> {
    const rows = await this.entities.find({
      select: { id: true, shortName: true, fullName: true, edrpou: true, billingRequired: true },
    });
    return rows
      .map((e) => ({
        id: e.id,
        name: e.shortName || e.fullName,
        code: e.edrpou,
        billingRequired: !!e.billingRequired,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  }

  /**
   * The vendor turns the payment in the module on / off. On: the legal entity gets its subscription with a free
   * period from today (when it has none yet) — its head sees «Оплата» and chooses a plan. Off: works by a separate
   * agreement again; the subscription and the invoices stay.
   */
  async setBillingRequired(id: string, required: boolean, by: AuthUser): Promise<VendorEntityRow> {
    const entity = await this.entities.findOneBy({ id });
    if (!entity) throw new NotFoundException(ENTITY_NOT_FOUND);
    const before = !!entity.billingRequired;
    if (before !== required) {
      await this.entities.update(id, { billingRequired: required });
      await this.audit.log('legal_entity', id, 'UPDATE', { billingRequired: [before, required] }, by);
    }
    if (required && !(await this.subs.findOneBy({ legalEntityId: id }))) {
      const settings = await this.settings();
      const sub = await this.subs.save(
        this.subs.create({
          legalEntityId: id,
          ownerUserId: null,
          plan: 'MONTHLY',
          trialUntil: addDays(todayIso(), Math.max(0, settings.trialDays - 1)),
          paidUntil: null,
        }),
      );
      await this.audit.log('subscription', sub.id, 'CREATE', { trialUntil: [null, sub.trialUntil] }, by);
    }
    this.gate.forget(id);
    return { id, name: entity.shortName || entity.fullName, code: entity.edrpou, billingRequired: required };
  }

  async extendTrial(id: string, until: string, by: AuthUser) {
    const sub = await this.subscription(id);
    const before = sub.trialUntil;
    sub.trialUntil = until;
    await this.subs.save(sub);
    this.gate.forget(sub.legalEntityId);
    await this.audit.log('subscription', sub.id, 'UPDATE', { trialUntil: [before, until] }, by);
    return (await this.list()).find((r) => r.id === id)!;
  }

  /** An invoice by hand: Enterprise or special terms — any amount, 1–36 months. */
  async vendorInvoice(id: string, dto: VendorInvoiceDto, by: AuthUser): Promise<InvoiceView> {
    const sub = await this.subscription(id);
    const entity = await this.entities.findOneBy({ id: sub.legalEntityId });
    if (!entity) throw new NotFoundException(ENTITY_NOT_FOUND);
    const settings = await this.settings();
    if (!settings.ready) {
      throw new BadRequestException(
        `Заповніть реквізити постачальника: ${missingSellerFields(settings.seller).join(', ')}`,
      );
    }
    return this.toInvoiceView(await this.issue(sub, entity, sub.plan, dto.months, dto.total, by, dto.description));
  }

  /** The vendor marks the money came (a payment the bank did not show: cash, another account). */
  async markPaid(invoiceId: string, paidAt: string | undefined, by: AuthUser): Promise<InvoiceView> {
    const inv = await this.invoices.findOneBy({ id: invoiceId });
    if (!inv) throw new NotFoundException('Рахунок не знайдено');
    return this.toInvoiceView(await this.pay(inv, { paidAt: paidAt ?? todayIso(), how: 'manual', txId: null, by }));
  }

  /**
   * The money came: the access is extended to the end of the invoice period, the plan follows the invoice, the
   * heads get a letter. The statement of the bank (BankService) and the vendor — the same way.
   */
  async pay(
    inv: Invoice,
    p: { paidAt: string; how: 'bank' | 'manual'; txId: string | null; by: AuthUser | null },
  ): Promise<Invoice> {
    if (inv.status !== 'ISSUED') throw new BadRequestException('Оплаченим можна позначити лише виставлений рахунок');
    if (!inv.subscriptionId) throw new BadRequestException('Підписку цього рахунку видалено разом з юрособою');
    const sub = await this.subscription(inv.subscriptionId);
    inv.status = 'PAID';
    inv.paidAt = p.paidAt;
    inv.paidHow = p.how;
    inv.bankTransactionId = p.txId;
    const before = sub.paidUntil;
    sub.paidUntil = paidUntilAfter(sub.paidUntil, inv.periodTo);
    sub.plan = inv.plan;
    await this.dataSource.transaction(async (m) => {
      await m.save(inv);
      await m.save(sub);
    });
    this.gate.forget(sub.legalEntityId);
    await this.audit.log(
      'invoice',
      inv.id,
      'UPDATE',
      { status: ['ISSUED', 'PAID'], paidUntil: [before, sub.paidUntil], paidHow: [null, p.how] },
      p.by,
    );
    if (inv.legalEntityId) {
      await this.toManagers(
        inv.legalEntityId,
        'Оплату отримано',
        [
          `Рахунок № ${inv.number} на ${money(inv.total)} грн оплачено.`,
          `Доступ до «Військового обліку» — до ${formatUa(sub.paidUntil)} включно.`,
          `Оплата: ${this.env.appUrl.replace(/\/$/, '')}/account/subscription`,
        ].join('\n'),
      );
    }
    return inv;
  }

  async cancel(invoiceId: string, by: AuthUser): Promise<InvoiceView> {
    const inv = await this.invoices.findOneBy({ id: invoiceId });
    if (!inv) throw new NotFoundException('Рахунок не знайдено');
    if (inv.status !== 'ISSUED') throw new BadRequestException('Скасувати можна лише неоплачений рахунок');
    inv.status = 'CANCELLED';
    await this.invoices.save(inv);
    await this.audit.log('invoice', inv.id, 'UPDATE', { status: ['ISSUED', 'CANCELLED'] }, by);
    return this.toInvoiceView(inv);
  }

  // ───────────── issuing ─────────────

  private buyer(entity: LegalEntity): BuyerDetails {
    return { name: entity.fullName, code: entity.edrpou, address: entity.address, phone: entity.phone };
  }

  /**
   * A new invoice with the next number of the year (one at a time — an advisory lock per year).
   * The seller and the buyer are copied into it.
   */
  async issue(
    sub: Subscription,
    entity: LegalEntity,
    plan: PlanCode,
    months: number,
    total: number,
    by: AuthUser | null,
    description?: string,
    letter: 'issued' | 'renew' | 'none' = 'issued',
  ): Promise<Invoice> {
    const settings = await this.settings();
    const today = todayIso();
    const period = nextPeriod(sub, today, months);
    const amounts = vatSplit(total, settings.seller.vatPayer);
    const year = yearOf(today);
    const line =
      description?.trim() ||
      `${settings.serviceName}, тариф «${PLAN_LABELS[plan]}», період з ${formatUa(period.from)} по ${formatUa(period.to)}`;

    const saved = await this.dataSource.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoices:${year}`]);
      const last = await m
        .getRepository(Invoice)
        .createQueryBuilder('i')
        .select('COALESCE(MAX(i.sequence), 0)', 'max')
        .where('i.year = :year', { year })
        .getRawOne<{ max: number | string }>();
      const sequence = Number(last?.max ?? 0) + 1;
      return m.getRepository(Invoice).save(
        m.getRepository(Invoice).create({
          year,
          sequence,
          number: invoiceNumber(settings.invoicePrefix, year, sequence),
          subscriptionId: sub.id,
          legalEntityId: entity.id,
          plan,
          periodFrom: period.from,
          periodTo: period.to,
          description: line,
          ...amounts,
          issuedAt: today,
          dueDate: addDays(today, settings.dueDays),
          status: 'ISSUED',
          seller: settings.seller,
          buyer: this.buyer(entity),
          createdBy: by?.email ?? 'система',
        }),
      );
    });
    await this.audit.log(
      'invoice',
      saved.id,
      'CREATE',
      { number: [null, saved.number], total: [null, saved.total] },
      by,
    );
    if (letter !== 'none') {
      const until = sub.paidUntil && sub.paidUntil > sub.trialUntil ? sub.paidUntil : sub.trialUntil;
      const lines =
        letter === 'renew'
          ? [
              `Доступ до «Військового обліку» оплачено до ${formatUa(until)}. Щоб працювати далі без перерви, оплатіть рахунок № ${saved.number} на ${money(saved.total)} грн до ${formatUa(saved.dueDate)}.`,
            ]
          : [
              `Виставлено рахунок № ${saved.number} на ${money(saved.total)} грн. Оплатіть до ${formatUa(saved.dueDate)}.`,
            ];
      lines.push(
        'Вкажіть номер рахунку в призначенні платежу — оплата зарахується сама. Рахунок у вкладенні (.docx).',
        `Оплата: ${this.env.appUrl.replace(/\/$/, '')}/account/subscription`,
      );
      const sent = await this.toManagers(
        entity.id,
        letter === 'renew' ? 'Продовження доступу' : `Рахунок № ${saved.number}`,
        lines.join('\n'),
        await this.attachment(saved),
      );
      if (sent) {
        saved.sentAt = new Date();
        await this.invoices.update(saved.id, { sentAt: saved.sentAt });
      }
    }
    return saved;
  }

  private async attachment(inv: Invoice) {
    return {
      filename: `Рахунок ${inv.number}.docx`,
      content: await buildInvoice(inv),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  /** Who gets the letters about the invoices: the heads and the accountant of the legal entity. */
  private async managerEmails(legalEntityId: string | null): Promise<string[]> {
    if (!legalEntityId) return [];
    const heads = await this.users.find({
      where: { legalEntityId, isActive: true, role: In(BILLING_RECIPIENTS) },
      select: { email: true },
    });
    return heads.map((h) => h.email);
  }

  /** The heads and the accountant of the legal entity — they pay. true — the letter went. */
  private async toManagers(
    legalEntityId: string,
    subject: string,
    text: string,
    file?: { filename: string; content: Buffer; contentType: string },
  ): Promise<boolean> {
    const to = await this.managerEmails(legalEntityId);
    if (!to.length) return false;
    return this.notifications.sendTo(to, subject, text, file);
  }

  /** The invoice by mail with its .docx — to the accountant who pays, or to the heads of the legal entity. */
  async sendInvoice(id: string, to: string | undefined, user: AuthUser) {
    const inv = await this.invoices.findOneBy({ id });
    const own = !!inv && user.legalEntityId === inv.legalEntityId && SUBSCRIPTION_MANAGERS.includes(user.role);
    if (!inv || !(own || user.role === 'ADMIN' || user.role === 'VENDOR')) {
      throw new NotFoundException('Рахунок не знайдено');
    }
    if (inv.status !== 'ISSUED') throw new BadRequestException('Надіслати можна лише неоплачений рахунок');
    const recipients = to ? [to.trim().toLowerCase()] : await this.managerEmails(inv.legalEntityId);
    if (!recipients.length) throw new BadRequestException('Немає кому надіслати — вкажіть email');
    const text = [
      `Рахунок № ${inv.number} на ${money(inv.total)} грн за доступ до «Військового обліку» для ${inv.buyer?.name ?? ''} — у вкладенні (.docx).`,
      `Оплатіть до ${formatUa(inv.dueDate)} і вкажіть номер рахунку в призначенні платежу — оплата зарахується сама.`,
    ].join('\n');
    const sent = await this.notifications.sendTo(
      recipients,
      `Рахунок № ${inv.number}`,
      text,
      await this.attachment(inv),
    );
    if (!sent) throw new BadRequestException('Пошту не налаштовано (SMTP_URL / MAIL_FROM)');
    inv.sentAt = new Date();
    await this.invoices.update(inv.id, { sentAt: inv.sentAt });
    await this.audit.log('invoice', inv.id, 'UPDATE', { sentAt: [null, inv.sentAt.toISOString()] }, user);
    return { sentTo: recipients.length, invoice: this.toInvoiceView(inv) };
  }

  /** The price of a plan; null — not offered (Enterprise — as agreed). */
  planPrice(settings: BillingSettingsView, plan: PlanCode): number | null {
    if (plan === 'ENTERPRISE') return null;
    return plan === 'MONTHLY' ? settings.monthlyPrice : settings.yearlyPrice;
  }

  /** The subscription of a legal entity that pays here — created (monthly, its free period) when it has none. */
  async subscriptionOf(entity: LegalEntity): Promise<Subscription> {
    const found = await this.subs.findOneBy({ legalEntityId: entity.id });
    if (found) return found;
    const settings = await this.settings();
    const registered = entity.createdAt ? entity.createdAt.toISOString().slice(0, 10) : todayIso();
    return this.subs.save(
      this.subs.create({
        legalEntityId: entity.id,
        ownerUserId: null,
        plan: 'MONTHLY',
        trialUntil: addDays(registered, Math.max(0, settings.trialDays - 1)),
        paidUntil: null,
      }),
    );
  }

  /**
   * The next period before the paid one ends: a monthly or yearly plan whose access ends within RENEW_DAYS and has
   * no invoice waiting gets the invoice by mail (the morning reading of the bank runs it).
   */
  async renewDue(today = todayIso()): Promise<number> {
    const settings = await this.settings();
    if (!settings.ready) return 0;
    const [subs, open, entities] = await Promise.all([
      this.subs.find(),
      this.invoices.find({ where: { status: 'ISSUED' }, select: { id: true, subscriptionId: true } }),
      this.entities.find({ where: { billingRequired: true } }),
    ]);
    const waiting = new Set(open.map((i) => i.subscriptionId));
    const entityOf = new Map(entities.map((e) => [e.id, e]));
    let issued = 0;
    for (const sub of subs) {
      const entity = entityOf.get(sub.legalEntityId);
      if (!entity || sub.plan === 'ENTERPRISE' || waiting.has(sub.id)) continue;
      const until = sub.paidUntil && sub.paidUntil > sub.trialUntil ? sub.paidUntil : sub.trialUntil;
      const left = daysBetween(today, until);
      if (left < 0 || left > RENEW_DAYS) continue;
      const total = this.planPrice(settings, sub.plan);
      if (total === null) continue;
      await this.issue(
        sub,
        entity,
        sub.plan,
        PLAN_MONTHS[sub.plan as Exclude<PlanCode, 'ENTERPRISE'>],
        total,
        null,
        undefined,
        'renew',
      );
      issued++;
    }
    return issued;
  }

  /** Letters to the vendor: the vendor accounts and the e-mail of the seller. */
  private async notifyVendor(subject: string, text: string) {
    const [vendors, settings] = await Promise.all([
      this.users.find({ where: { role: 'VENDOR', isActive: true }, select: { email: true } }),
      this.settings(),
    ]);
    const to = [...vendors.map((v) => v.email), settings.seller.email].filter(Boolean);
    if (!to.length || !(await this.notifications.sendTo(to, subject, text))) {
      this.logger.warn('Email to the vendor not sent');
    }
  }
}
