import { TestBed } from '@angular/core/testing';
import type {
  InvoiceView,
  VendorBillingData,
  ServiceContractView,
  VendorContractRow,
  VendorContractsView,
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
/** Signed offers: one sent, one given up, one legal entity that has not signed. */
const SENT: VendorContractRow = {
  kind: 'OFFER',
  sourceId: 'sig1',
  legalEntityId: 'le1',
  entityName: 'ТОВ «Вигадана»',
  edrpou: '00000000',
  label: '2026-11',
  // 00:30 in Kyiv on 15.12 — still the 14th in UTC
  signedAt: '2026-12-14T22:30:00Z',
  signerName: 'Вигаданий Керівник',
  mail: { status: 'SENT', attempts: 1, sentAt: '2026-12-14T22:31:00Z', lastError: '' },
};
const GAVE_UP: VendorContractRow = {
  ...SENT,
  legalEntityId: 'le2',
  entityName: 'ПП «Тестова»',
  edrpou: '11111111',
  sourceId: 'sig2',
  mail: { status: 'FAILED', attempts: 10, sentAt: null, lastError: 'Error · EENVELOPE · SMTP 550' },
};
const UNSIGNED: VendorContractRow = {
  ...SENT,
  legalEntityId: 'le3',
  entityName: 'ТОВ «Ще не підписала»',
  edrpou: '22222222',
  sourceId: null,
  signedAt: null,
  mail: null,
};
/** The approved sign-up statement of le1, its letter waiting. */
const STATEMENT: VendorContractRow = {
  ...SENT,
  kind: 'SIGNUP',
  sourceId: 'req1',
  label: '',
  mail: { status: 'PENDING', attempts: 0, sentAt: null, lastError: '' },
};
const CONTRACTS: VendorContractsView = {
  rows: [STATEMENT, SENT, GAVE_UP, UNSIGNED],
  noRecipients: false,
  mailConfigured: true,
  failed: 1,
  pending: 0,
};
const DATA: VendorBillingData = {
  subscriptions: [SUB],
  invoices: [INVOICE, { ...INVOICE, id: 'inv2', number: 'ВО-2', status: 'PAID' }],
  entities: [],
  contracts: CONTRACTS,
  serviceContracts: [
    {
      id: 'c1',
      legalEntityId: 'le1',
      entityName: 'ТОВ «Вигадана»',
      edrpou: '00000000',
      headName: 'Тест ТЕСТЕНКО',
      number: '12/2026',
      date: '2026-12-18',
      status: 'DRAFT',
      customerSigned: true,
      vendorSigned: false,
      customerSignerName: 'Тестенко Тест Тестович',
      vendorSignerName: '',
      signedAt: null,
    },
    {
      id: 'c2',
      legalEntityId: 'le2',
      entityName: 'ПП «Тестова»',
      edrpou: '11111111',
      headName: '',
      number: '7/2026',
      date: '2026-12-01',
      status: 'SIGNED',
      customerSigned: true,
      vendorSigned: true,
      customerSignerName: 'А',
      vendorSignerName: 'Б',
      signedAt: '2026-12-02T10:00:00Z',
    },
  ],
};

type State = {
  subscriptionActions: (r: VendorSubscriptionRow) => MenuAction[];
  invoiceActions: (i: InvoiceView) => MenuAction[];
  selectedId: () => string | null;
  downloadContract: (r: VendorContractRow) => void;
  resendContract: (r: VendorContractRow) => void;
  cancelContract: (c: ServiceContractView) => Promise<void>;
};

function render(contracts: Partial<VendorContractsView> = {}, entity?: string) {
  const download = vi.fn(async () => undefined);
  const service = {
    setRequired: vi.fn(async () => undefined),
    resendContract: vi.fn(async (): Promise<VendorContractRow> => SENT),
    cancelServiceContract: vi.fn(async () => undefined),
    contractUrl: (kind: string, id: string) => `api/billing/contracts/${kind}/${id}/download`,
    invoiceUrl: (id: string) => `/api/vendor/invoices/${id}/docx`,
  };
  const page = renderPage<VendorSubscriptionsComponent, State>(VendorSubscriptionsComponent, {
    inputs: { data: { ...DATA, contracts: { ...CONTRACTS, ...contracts } }, entity },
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
    // the subscriptions and the invoices; the signed contracts have their two buttons (the approved mockup)
    const tables = 'section:not([aria-labelledby="contracts-title"])';
    expect(
      el.querySelectorAll(`${tables} tbody ui-button, ${tables} tbody a[download]`),
    ).toHaveLength(0);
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

describe('VendorSubscriptionsComponent — підписані договори', () => {
  /** The row of the documents table of one legal entity (its offer, unless another kind is named). */
  const rowOf = (el: HTMLElement, id: string, kind = 'OFFER') =>
    el.querySelector<HTMLElement>(`[data-entity="${id}"][data-kind="${kind}"]`)!;

  it('«Підписані документи»: a row per document with its «Тип»', () => {
    const { el } = render();
    expect(el.querySelector('#contracts-title')?.textContent).toContain('Підписані документи');
    const head = [
      ...el.querySelectorAll('section[aria-labelledby="contracts-title"] thead th'),
    ].map((th) => th.textContent?.trim());
    expect(head).toContain('Тип');
    expect(rowOf(el, 'le1', 'SIGNUP').textContent).toContain('Заява про реєстрацію');
    expect(rowOf(el, 'le1').textContent).toContain('Акцепт оферти');
    expect(rowOf(el, 'le1').textContent).toContain('ред. 2026-11');
  });

  it('«Додати договір» and the contracts not signed by both sides yet, each with «Продовжити»', () => {
    const { el } = render();
    const section = el.querySelector('section[aria-labelledby="contracts-title"]')!;
    const add = [...section.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Додати договір'),
    );
    expect(add?.getAttribute('href')).toBe('/vendor/contracts/new');
    const drafts = section.querySelector('[data-drafts]')!;
    expect(drafts.textContent).toContain('№ 12/2026');
    expect(drafts.textContent).toContain('є підпис замовника, немає вашого підпису');
    expect(drafts.textContent).not.toContain('7/2026');
    const next = [...drafts.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Продовжити'),
    );
    expect(next?.getAttribute('href')).toBe('/vendor/contracts/new?id=c1');
  });

  it('«Скасувати» a contract not signed by both yet — after a confirmation', async () => {
    const { s, el, service, toast, confirm } = render();
    const drafts = el.querySelector('[data-drafts]')!;
    expect(
      [...drafts.querySelectorAll('ui-button')].some((b) => b.textContent?.includes('Скасувати')),
    ).toBe(true);
    await s.cancelContract(DATA.serviceContracts[0]);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Скасувати договір № 12/2026?' }),
    );
    expect(service.cancelServiceContract).toHaveBeenCalledWith('c1');
    expect(toast.success).toHaveBeenCalledWith('Договір № 12/2026 скасовано');
  });

  it('a waiting letter while the mail is not configured: «не надіслано — пошту не налаштовано»', () => {
    const waiting = rowOf(render({ mailConfigured: false }).el, 'le1', 'SIGNUP');
    expect(waiting.textContent).toContain('не надіслано — пошту не налаштовано');
    TestBed.resetTestingModule();
    const queued = rowOf(render().el, 'le1', 'SIGNUP');
    expect(queued.textContent).not.toContain('пошту не налаштовано');
  });

  it('кожна юрособа: дата підпису за Києвом, стан листа; без підпису — без кнопок', () => {
    const { el } = render();
    const sent = rowOf(el, 'le1');
    expect(sent.textContent).toContain('Підписано 15.12.2026');
    expect(sent.textContent).toContain('Надіслано на пошту 15.12.2026');
    expect(sent.querySelectorAll('ui-button')).toHaveLength(2);
    const failed = rowOf(el, 'le2');
    expect(failed.textContent).toContain('Не вдалося надіслати');
    expect(failed.textContent).toContain('Спроба 10 з 10 · Error · EENVELOPE · SMTP 550');
    const unsigned = rowOf(el, 'le3');
    expect(unsigned.textContent).toContain('Не підписано');
    expect(unsigned.querySelectorAll('ui-button')).toHaveLength(0);
  });

  it('попередження: немає адрес, пошту не налаштовано, не вдалося надіслати', () => {
    const quiet = render({ failed: 0 }).el.textContent ?? '';
    expect(quiet).not.toContain('Не вказано пошту для підписаних договорів');
    expect(quiet).not.toContain('Пошту ще не налаштовано');
    expect(quiet).not.toContain('Не вдалося надіслати договорів');
    TestBed.resetTestingModule();
    const text =
      render({ noRecipients: true, mailConfigured: false, pending: 2 }).el.textContent ?? '';
    expect(text).toContain('Не вказано пошту для підписаних договорів');
    expect(text).toContain('Листів із договорами в черзі: 2');
    expect(text).toContain('Не вдалося надіслати договорів: 1');
  });

  it('посилання з листа (?entity=) підсвічує юрособу', () => {
    const { el } = render({}, 'le2');
    expect(rowOf(el, 'le2').classList).toContain('bg-brand-50');
    expect(rowOf(el, 'le1').classList).not.toContain('bg-brand-50');
  });

  it('«Завантажити договір» — zip; «Надіслати ще раз» — новий лист і зрозумілий тост', async () => {
    const { s, download, service, toast } = render();
    s.downloadContract(SENT);
    expect(download).toHaveBeenCalledWith(
      'api/billing/contracts/OFFER/sig1/download',
      'oferta-00000000.zip',
    );
    s.downloadContract(STATEMENT);
    expect(download).toHaveBeenCalledWith(
      'api/billing/contracts/SIGNUP/req1/download',
      'zayava-reiestratsiia-00000000.zip',
    );
    s.resendContract(GAVE_UP);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(service.resendContract).toHaveBeenCalledWith('OFFER', 'sig2');
    expect(toast.success).toHaveBeenCalledWith('ПП «Тестова»: документ надіслано на пошту');
    service.resendContract.mockResolvedValueOnce({
      ...GAVE_UP,
      mail: { ...GAVE_UP.mail!, status: 'PENDING' },
    });
    s.resendContract(GAVE_UP);
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'ПП «Тестова»: лист у черзі — піде, щойно запрацює пошта',
      ),
    );
  });
});
