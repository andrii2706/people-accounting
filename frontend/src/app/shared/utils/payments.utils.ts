import type { InvoiceDetail, SellerDetails } from '../interfaces/subscription.interface';
import { isoToDisplay } from './date.utils';
import { money } from './money.utils';

/**
 * The lines of the supplier on an invoice (as on the .docx): the name, the account, the code, the address, the tax.
 * An old invoice may lack a field of the requisites — it is left out.
 */
export function invoiceParty(seller: Partial<SellerDetails>): string[] {
  const s = {
    name: '',
    code: '',
    ipn: '',
    address: '',
    iban: '',
    bank: '',
    phone: '',
    email: '',
    taxNote: '',
    ...seller,
  };
  return [
    s.name,
    s.iban ? `р/р ${s.iban}${s.bank ? `, у банку ${s.bank}` : ''}` : '',
    s.code ? `Код за ЄДРПОУ ${s.code}${s.ipn ? `, ІПН ${s.ipn}` : ''}` : '',
    [s.address, s.phone ? `тел. ${s.phone}` : '', s.email].filter(Boolean).join(', '),
    s.taxNote,
  ].filter((line) => !!line?.trim());
}

/** What to write in the purpose of the payment — the statement of the bank pays the invoice by it. */
export function invoicePurpose(
  i: Pick<InvoiceDetail, 'number' | 'issuedAt' | 'vatAmount'> & {
    seller: Pick<SellerDetails, 'vatPayer'>;
  },
): string {
  const vat = i.seller.vatPayer ? `, у т.ч. ПДВ ${money(i.vatAmount)} грн` : ', без ПДВ';
  return `Оплата за рахунком № ${i.number} від ${isoToDisplay(i.issuedAt)}${vat}`;
}
