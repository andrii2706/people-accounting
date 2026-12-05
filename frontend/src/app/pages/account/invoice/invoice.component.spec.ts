import type { InvoiceDetail } from '../../../shared/interfaces/subscription.interface';
import { EMPTY_SELLER } from '../../../shared/constants/subscription.constants';
import { AccountService } from '../../../shared/services/account.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { renderPage } from '../../../testing/page.testing';
import { InvoiceComponent } from './invoice.component';

/** A fictional invoice waiting for the payment. */
const INVOICE: InvoiceDetail = {
  id: 'inv1',
  number: 'ВО-2026-0007',
  plan: 'YEARLY',
  periodFrom: '2026-12-01',
  periodTo: '2027-11-30',
  issuedAt: '2026-11-20',
  dueDate: '2026-11-25',
  total: 6000,
  vatAmount: 1000,
  net: 5000,
  status: 'ISSUED',
  paidAt: null,
  overdue: true,
  paidHow: null,
  sentAt: null,
  legalEntityId: 'le1',
  buyerName: 'ТОВ «Вигадана»',
  description: 'Доступ до «Військового обліку», тариф «Річний»',
  totalInWords: 'Шість тисяч гривень 00 копійок',
  seller: {
    ...EMPTY_SELLER,
    name: 'ТОВ «Вигаданий постачальник»',
    code: '12345678',
    vatPayer: true,
  },
  buyer: { name: 'ТОВ «Вигадана»', code: '40000001', address: 'м. Тестове', phone: '' },
  payments: [],
};

type State = { print: () => void; docx: () => void };

describe('InvoiceComponent — рахунок для друку / PDF', () => {
  const render = () => {
    const download = vi.fn(async () => undefined);
    const page = renderPage<InvoiceComponent, State>(InvoiceComponent, {
      inputs: { invoice: INVOICE },
      providers: [
        { provide: AccountService, useValue: { invoiceUrl: (id: string) => `/api/inv/${id}` } },
        { provide: FileDownloadService, useValue: { download, busy: () => null } },
      ],
    });
    return { ...page, download };
  };

  it('постачальник, платник, суми з ПДВ, сума прописом, призначення платежу, стан', () => {
    const { el } = render();
    const text = el.textContent ?? '';
    expect(text).toContain('Рахунок на оплату № ВО-2026-0007');
    expect(text).toContain('ТОВ «Вигаданий постачальник»');
    expect(text).toContain('Код за ЄДРПОУ 40000001');
    expect(text).toContain('6 000,00');
    expect(text).toContain('1 000,00');
    expect(text).toContain('Шість тисяч гривень');
    expect(text).toContain(
      'Оплата за рахунком № ВО-2026-0007 від 20.11.2026, у т.ч. ПДВ 1 000,00 грн',
    );
    expect(text).toContain('прострочено');
  });

  it('«Друкувати / зберегти PDF» — вікно друку браузера; .docx — завантаження', () => {
    const { s, download } = render();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    s.print();
    expect(print).toHaveBeenCalled();
    s.docx();
    expect(download).toHaveBeenCalledWith('/api/inv/inv1', 'rakhunok.docx');
  });
});
