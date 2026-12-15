import type { BillingSettingsView, PricingForm } from '../interfaces/subscription.interface';
import { PATTERN } from '../validators/employee-rules';

/** «749», «1 250,50» → 749, 1250.5; empty — null (the plan is not offered); not a number — NaN. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return /^\d+(\.\d{1,2})?$/.test(t) ? n : Number.NaN;
}

export function pricingToForm(s: BillingSettingsView): PricingForm {
  const price = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
  return {
    seller: { ...s.seller },
    monthlyPrice: price(s.monthlyPrice),
    yearlyPrice: price(s.yearlyPrice),
    enterpriseText: s.enterpriseText,
    serviceName: s.serviceName,
    invoicePrefix: s.invoicePrefix,
    dueDays: s.dueDays,
    trialDays: s.trialDays,
    contractsEmails: s.contractsEmails ?? '',
  };
}

/** «Пошта для підписаних договорів» — at most so many addresses (the backend checks the same). */
export const CONTRACTS_EMAILS_MAX = 5;

export const CONTRACTS_EMAILS_MESSAGE = `До ${CONTRACTS_EMAILS_MAX} адрес через кому, приклад: contracts@company.ua`;

/** Every address valid and no more than 5; empty is fine (the vendor accounts get the letters). */
export function validContractsEmails(value: string): boolean {
  const list = [
    ...new Set(
      value
        .split(/[,;\s]+/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  return list.length <= CONTRACTS_EMAILS_MAX && list.every((x) => PATTERN.email.test(x));
}
