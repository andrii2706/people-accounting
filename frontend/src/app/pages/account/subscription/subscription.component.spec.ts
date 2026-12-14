import { TestBed } from '@angular/core/testing';
import type {
  InvoiceView,
  SubscriptionView,
} from '../../../shared/interfaces/subscription.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { AccountService } from '../../../shared/services/account.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { renderPage } from '../../../testing/page.testing';
import { SubscriptionComponent } from './subscription.component';

/** A fictional paid invoice of the client. */
const INVOICE: InvoiceView = {
  id: 'inv1',
  number: 'ВО-1',
  plan: 'MONTHLY',
  periodFrom: '2026-11-01',
  periodTo: '2026-11-30',
  issuedAt: '2026-10-25',
  dueDate: '2026-10-30',
  total: 500,
  vatAmount: 0,
  status: 'PAID',
  paidAt: '2026-10-28',
  overdue: false,
  paidHow: 'bank',
  sentAt: null,
  legalEntityId: 'le1',
  buyerName: 'ТОВ «Вигадана»',
};
const DATA: SubscriptionView = {
  required: true,
  state: 'ACTIVE',
  plan: 'MONTHLY',
  trialUntil: null,
  paidUntil: '2026-11-30',
  daysLeft: 10,
  enterpriseRequestedAt: null,
  plans: [],
  invoices: [INVOICE],
  canManage: true,
  canSeePayments: true,
  paymentStatus: 'PAID',
  payments: [
    {
      id: 'tx1',
      bookedOn: '2026-10-28',
      amount: 500,
      docNumber: '715',
      purpose: 'Оплата за рахунком № ВО-1',
      invoiceId: 'inv1',
      invoiceNumber: 'ВО-1',
      source: 'api',
    },
  ],
  sellerReady: true,
  bankAuto: true,
};

type State = { invoiceActions: (i: InvoiceView) => MenuAction[] };

describe('SubscriptionComponent — рахунки клієнта', () => {
  it('короткі заголовки з підказкою; файл рахунку — у меню рядка, через завантаження', async () => {
    const download = vi.fn(async () => undefined);
    const { el, s } = renderPage<SubscriptionComponent, State>(SubscriptionComponent, {
      inputs: { data: DATA },
      providers: [
        { provide: AccountService, useValue: { invoiceUrl: (id: string) => `/api/inv/${id}` } },
        { provide: FileDownloadService, useValue: { download, busy: () => null } },
      ],
    });
    const head = [...el.querySelectorAll('thead th')].find(
      (th) => th.textContent?.trim() === '№ і дата',
    );
    expect(head?.getAttribute('title')).toBe('Номер і дата рахунку');
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(el.querySelectorAll('tbody a, tbody ui-button')).toHaveLength(0);
    const actions = s.invoiceActions(INVOICE);
    expect(actions.map((a) => a.label)).toEqual(['Рахунок .docx', 'Друк / PDF']);
    expect(actions[1].link).toEqual(['/account/invoices', 'inv1']);
    await actions[0].run?.();
    expect(download).toHaveBeenCalledWith('/api/inv/inv1', 'rakhunok.docx');
  });

  const render = (data: SubscriptionView, auth: Record<string, unknown> = {}) =>
    renderPage<SubscriptionComponent, State>(SubscriptionComponent, {
      inputs: { data },
      auth,
      providers: [
        { provide: AccountService, useValue: { invoiceUrl: (id: string) => `/api/inv/${id}` } },
        { provide: FileDownloadService, useValue: { download: vi.fn(), busy: () => null } },
      ],
    });
  const accountant = {
    user: () => ({ id: 'u9', fullName: 'Бухгалтер', role: 'ACCOUNTANT', legalEntityId: 'le1' }),
  };

  it('«Мої оплати»: стан оплати, дата оплати рахунку, платіжки з виписки', () => {
    const { el } = render(DATA);
    expect(el.querySelector('h1')?.textContent).toContain('Мої оплати');
    expect(el.querySelector('[data-testid="payment-status"]')?.textContent?.trim()).toBe(
      'оплачено',
    );
    const text = el.textContent ?? '';
    expect(text).toContain('28.10.2026');
    expect(text).toContain('з виписки банку');
    expect(text).toContain('Платіжки');
    expect(text).toContain('715');
  });

  it('бухгалтер: читає й завантажує, тариф не змінює, листом не надсилає, «До роботи» немає', () => {
    const open: InvoiceView = { ...INVOICE, id: 'inv2', status: 'ISSUED', paidAt: null };
    const { el } = render(
      {
        ...DATA,
        canManage: false,
        paymentStatus: 'PENDING',
        invoices: [open, INVOICE],
      },
      accountant,
    );
    expect(el.querySelector('[data-testid="payment-status"]')?.textContent?.trim()).toBe(
      'очікує оплати',
    );
    expect(el.textContent).toContain('Завантажити рахунок');
    expect(el.textContent).not.toContain('Змінити тариф');
    expect(el.querySelector('#send-to')).toBeNull();
    expect(el.textContent).not.toContain('До роботи');
  });

  it('кадровик: лише стан доступу — без рахунків, сум і платіжок', () => {
    const { el } = render({
      ...DATA,
      state: 'EXPIRED',
      canManage: false,
      canSeePayments: false,
      paymentStatus: 'OVERDUE',
      invoices: [],
      payments: [],
    });
    expect(el.querySelector('table')).toBeNull();
    expect(el.querySelector('[data-testid="payment-status"]')).toBeNull();
    expect(el.textContent).toContain('Зверніться до керівника');
    expect(el.textContent).toContain('бачать директор, адміністратор юрособи та бухгалтер');
  });

  it('юрособа не платить у модулі: увійшов з порталу — посилання на оплату на порталі', () => {
    const portal = render(
      { ...DATA, required: false },
      {
        user: () => ({ id: 'u2', role: 'DIRECTOR', legalEntityId: 'le1', via: 'portal' }),
      },
    );
    expect(portal.el.querySelector('a[href="/settings/billing"]')?.textContent).toContain(
      'Оплати на порталі',
    );
    TestBed.resetTestingModule();
    const own = render({ ...DATA, required: false });
    expect(own.el.querySelector('a[href="/settings/billing"]')).toBeNull();
    expect(own.el.textContent).toContain('за окремим договором');
  });
});
