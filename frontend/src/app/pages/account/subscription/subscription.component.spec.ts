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
    expect(actions.map((a) => a.label)).toEqual(['Рахунок .docx']);
    await actions[0].run?.();
    expect(download).toHaveBeenCalledWith('/api/inv/inv1', 'rakhunok.docx');
  });
});
