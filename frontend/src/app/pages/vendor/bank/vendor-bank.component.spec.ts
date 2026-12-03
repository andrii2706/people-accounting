import { of } from 'rxjs';
import type { BankStatusView, BankTxView } from '../../../shared/interfaces/subscription.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { renderPage } from '../../../testing/page.testing';
import { VendorBankComponent } from './vendor-bank.component';

/** A fictional payment the statement could not tie to an invoice. */
const TX: BankTxView = {
  id: 'tx1',
  bookedOn: '2026-11-28',
  amount: 500,
  payerName: 'ТОВ «Вигадана»',
  payerCode: '00000000',
  purpose: 'Оплата за доступ',
  status: 'UNMATCHED',
  note: 'немає номера рахунку',
  invoiceNumber: null,
  legalEntityId: 'le1',
  companyName: null,
  source: 'file',
};
const BANK: BankStatusView = {
  connected: false,
  provider: '',
  schedule: '',
  runs: [],
  unmatched: [TX],
};

type State = { txActions: (tx: BankTxView) => MenuAction[] };

describe('VendorBankComponent — оплати з банку', () => {
  it('короткий заголовок з підказкою; «Зарахувати» і «Не за модуль» — у меню рядка', async () => {
    const api = {
      bank: vi.fn(async () => BANK),
      subscriptions: () =>
        of([{ legalEntityId: 'le1', entityName: 'ТОВ «Вигадана»', entityCode: '00000000' }]),
      link: vi.fn(async () => undefined),
      ignore: vi.fn(async () => undefined),
    };
    const { el, s, update, fixture, confirm } = renderPage<VendorBankComponent, State>(
      VendorBankComponent,
      { providers: [{ provide: VendorBillingService, useValue: api }] },
    );
    await fixture.whenStable();
    update();
    const head = [...el.querySelectorAll('thead th')].find(
      (th) => th.textContent?.trim() === 'Кому',
    );
    expect(head?.getAttribute('title')).toBe('Зарахувати юрособі (на скільки місяців)');
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(el.querySelectorAll('tbody ui-button')).toHaveLength(0);
    const actions = s.txActions(TX);
    expect(actions.map((a) => a.label)).toEqual(['Зарахувати', 'Не за модуль']);
    expect(actions[1].danger).toBe(true);
    await actions[0].run?.();
    expect(confirm).toHaveBeenCalled();
    expect(api.link).toHaveBeenCalledWith('tx1', { legalEntityId: 'le1', months: 1 });
  });
});
