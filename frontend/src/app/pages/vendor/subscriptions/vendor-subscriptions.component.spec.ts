import type {
  InvoiceView,
  VendorBillingData,
  VendorSubscriptionRow,
} from '../../../shared/interfaces/subscription.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { renderPage } from '../../../testing/page.testing';
import { VendorSubscriptionsComponent } from './vendor-subscriptions.component';

/** A fictional subscription and two invoices: one issued, one paid. */
const SUB: VendorSubscriptionRow = {
  id: 'sub1',
  legalEntityId: 'le1',
  entityName: 'ТОВ «Вигадана»',
  entityCode: '00000000',
  ownerName: 'Вигаданий Керівник',
  ownerEmail: 'head@example.com',
  plan: 'MONTHLY',
  state: 'TRIAL',
  trialUntil: '2026-12-31',
  paidUntil: null,
  enterpriseRequestedAt: null,
  enterpriseNote: '',
  unpaidInvoices: 1,
  createdAt: '2026-11-01T10:00:00Z',
  billingRequired: true,
};
const INVOICE: InvoiceView = {
  id: 'inv1',
  number: 'ВО-1',
  plan: 'MONTHLY',
  periodFrom: '2026-12-01',
  periodTo: '2026-12-31',
  issuedAt: '2026-11-25',
  dueDate: '2026-11-30',
  total: 500,
  vatAmount: 0,
  status: 'ISSUED',
  paidAt: null,
  overdue: false,
  paidHow: null,
  sentAt: null,
  legalEntityId: 'le1',
  buyerName: 'ТОВ «Вигадана»',
};
const DATA: VendorBillingData = {
  subscriptions: [SUB],
  invoices: [INVOICE, { ...INVOICE, id: 'inv2', number: 'ВО-2', status: 'PAID' }],
  entities: [],
};

type State = {
  subscriptionActions: (r: VendorSubscriptionRow) => MenuAction[];
  invoiceActions: (i: InvoiceView) => MenuAction[];
  selectedId: () => string | null;
};

function render() {
  const download = vi.fn(async () => undefined);
  const service = {
    setRequired: vi.fn(async () => undefined),
    invoiceUrl: (id: string) => `/api/vendor/invoices/${id}/docx`,
  };
  const page = renderPage<VendorSubscriptionsComponent, State>(VendorSubscriptionsComponent, {
    inputs: { data: DATA },
    providers: [
      { provide: VendorBillingService, useValue: service },
      { provide: FileDownloadService, useValue: { download, busy: () => null } },
    ],
  });
  return { ...page, download, service };
}

describe('VendorSubscriptionsComponent — підписки й рахунки', () => {
  it('короткі заголовки з повним текстом у підказці; дії — лише в меню', () => {
    const { el } = render();
    const paid = [...el.querySelectorAll('thead th')].find(
      (th) => th.textContent?.trim() === 'Оплач. до',
    );
    expect(paid?.getAttribute('title')).toBe('Оплачено до');
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(3);
    expect(el.querySelectorAll('tbody ui-button, tbody a[download]')).toHaveLength(0);
  });

  it('меню підписки: пробний період і рахунок відкривають панель; вимкнути оплату — останнє', async () => {
    const { s, update, el, confirm, service } = render();
    const actions = s.subscriptionActions(SUB);
    expect(actions.map((a) => a.label)).toEqual([
      'Пробний період',
      'Рахунок вручну',
      'Вимкнути оплату',
    ]);
    expect(actions[2].danger).toBe(true);
    actions[0].run?.();
    actions[1].run?.();
    expect(s.selectedId()).toBe('sub1');
    update();
    // the panel keeps the forms, its old on/off buttons are in the menu now
    expect(el.textContent).toContain('Пробний період до');
    expect(el.textContent).not.toContain('Увімкнути знову');
    await actions[2].run?.();
    expect(confirm).toHaveBeenCalled();
    expect(service.setRequired).toHaveBeenCalledWith('le1', false);
    expect(s.subscriptionActions({ ...SUB, billingRequired: false }).map((a) => a.label)).toContain(
      'Увімкнути оплату знову',
    );
  });

  it('меню рахунку: файл через завантаження з помилкою в тості; скасувати — останнє', async () => {
    const { s, download } = render();
    const actions = s.invoiceActions(INVOICE);
    expect(actions.map((a) => a.label)).toEqual([
      'Рахунок .docx',
      'Надіслати керівникам юрособи',
      'Позначити оплаченим',
      'Скасувати рахунок',
    ]);
    expect(actions.at(-1)?.danger).toBe(true);
    await actions[0].run?.();
    expect(download).toHaveBeenCalledWith('/api/vendor/invoices/inv1/docx', 'rakhunok.docx');
    expect(s.invoiceActions(DATA.invoices[1]).map((a) => a.label)).toEqual(['Рахунок .docx']);
  });
});
