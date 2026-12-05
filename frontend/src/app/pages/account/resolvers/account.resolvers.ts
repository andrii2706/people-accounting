import { inject } from '@angular/core';
import type { ResolveFn } from '@angular/router';
import { forkJoin, from } from 'rxjs';
import { ACCOUNTANT_PROFILE } from '../../../shared/constants/auth.constants';
import type { LegalEntityInfo } from '../../../shared/interfaces/legal-entity.interface';
import type {
  InvoiceDetail,
  OfferPageData,
  SubscriptionView,
} from '../../../shared/interfaces/subscription.interface';
import { AccountService } from '../../../shared/services/account.service';
import { AuthService } from '../../../shared/services/auth.service';
import { resolveOr } from '../../../shared/utils/router.utils';

/** Where a failed page of the account area falls back: the start — for the accountant his profile (the start is «Оплата»). */
const fallback = () => (inject(AuthService).isAccountant() ? ACCOUNTANT_PROFILE : '/');

/** The offer text and where the legal entity stands with it. */
export const termsResolver: ResolveFn<OfferPageData> = () => {
  const account = inject(AccountService);
  return resolveOr(
    forkJoin({ terms: account.terms(), status: account.offerStatus() }),
    '/',
  ) as never;
};

/** Always fresh: the page shows the invoices and the term of access. */
export const subscriptionResolver: ResolveFn<SubscriptionView> = () =>
  resolveOr(from(inject(AccountService).subscriptionState(true)), fallback()) as never;

/** One invoice with its payment orders (to print / save as PDF); unknown — back to «Мої оплати». */
export const invoiceResolver: ResolveFn<InvoiceDetail> = (route) =>
  resolveOr(
    inject(AccountService).invoice(route.paramMap.get('id') ?? ''),
    '/account/subscription',
  ) as never;

/** The general requisites of the own legal entity. */
export const entityInfoResolver: ResolveFn<LegalEntityInfo> = () =>
  resolveOr(inject(AccountService).entityInfo(), fallback()) as never;
