import { EMPTY_SELLER } from '../constants/subscription.constants';
import { invoiceParty, invoicePurpose } from './payments.utils';

describe('payments.utils — рахунок для друку / PDF', () => {
  const seller = {
    ...EMPTY_SELLER,
    name: 'ФОП Вигаданий Постачальник',
    code: '1234567890',
    address: 'м. Тестове, вул. Уявна, 9',
    iban: 'UA213223130000026007233566001',
    bank: 'АТ «Тестовий банк»',
    phone: '+380500000001',
    taxNote: 'Платник єдиного податку 3 групи',
  };

  it('постачальник: назва, рахунок у банку, код, адреса з телефоном, податок — без порожніх рядків', () => {
    expect(invoiceParty(seller)).toEqual([
      'ФОП Вигаданий Постачальник',
      'р/р UA213223130000026007233566001, у банку АТ «Тестовий банк»',
      'Код за ЄДРПОУ 1234567890',
      'м. Тестове, вул. Уявна, 9, тел. +380500000001',
      'Платник єдиного податку 3 групи',
    ]);
    expect(invoiceParty({ ...EMPTY_SELLER, name: 'Х' })).toEqual(['Х']);
  });

  it('призначення платежу — номер і дата рахунку, ПДВ або «без ПДВ»', () => {
    const inv = { number: 'ВО-2026-0007', issuedAt: '2026-11-20', vatAmount: 100 };
    expect(invoicePurpose({ ...inv, seller: { vatPayer: false } })).toBe(
      'Оплата за рахунком № ВО-2026-0007 від 20.11.2026, без ПДВ',
    );
    expect(invoicePurpose({ ...inv, seller: { vatPayer: true } })).toBe(
      'Оплата за рахунком № ВО-2026-0007 від 20.11.2026, у т.ч. ПДВ 100,00 грн',
    );
  });
});
