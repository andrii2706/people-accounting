import { YOUCONTROL_COMPANY_URL } from '../constants/legal-entity.constants';
import { EMPTY_LEGAL_ENTITY } from '../constants/legal-entity.constants';
import type {
  LegalEntity,
  LegalEntityBody,
  LegalEntityForm,
  LegalEntityInfo,
  LegalEntitySummary,
  RegistryCompany,
} from '../interfaces/legal-entity.interface';
import type { InfoRow, SelectOption } from '../interfaces/ui.interface';
import { PATTERN } from '../validators/employee-rules';

/** Link to the company in YouControl; '' while the code is not valid. */
export function youControlUrl(code: string): string {
  const c = code.trim();
  return PATTERN.companyCode.test(c) ? YOUCONTROL_COMPANY_URL.replace('{code}', c) : '';
}

/** Saved entity → form model (null → a blank form). */
export function legalEntityToForm(entity: LegalEntity | null): LegalEntityForm {
  if (!entity) return { ...EMPTY_LEGAL_ENTITY };
  const form = { ...EMPTY_LEGAL_ENTITY };
  for (const key of Object.keys(form) as (keyof LegalEntityForm)[]) {
    const value = entity[key];
    form[key] = value === null || value === undefined ? '' : String(value);
  }
  if (entity.reservationQuotaPercent !== null) {
    form.reservationQuotaPercent = percentText(entity.reservationQuotaPercent);
  }
  return form;
}

/** Form model → request body: trimmed strings, the quota percent as a number (comma allowed), empty — null. */
export function legalEntityBody(model: LegalEntityForm): LegalEntityBody {
  const trimmed = { ...model };
  for (const key of Object.keys(trimmed) as (keyof LegalEntityForm)[])
    trimmed[key] = trimmed[key].trim();
  return {
    ...trimmed,
    reservationQuotaPercent: parsePercent(trimmed.reservationQuotaPercent),
    reservationQuotaDocDate: trimmed.reservationQuotaDocDate || null,
    reservationQuotaValidUntil: trimmed.reservationQuotaValidUntil || null,
  };
}

/**
 * Registry data on top of the form: fills only what the registry knows, does not touch the
 * responsible person, the phone, e-mail or the letter prefix. Empty values from the registry keep the form.
 */
export function applyRegistry(model: LegalEntityForm, company: RegistryCompany): LegalEntityForm {
  return {
    ...model,
    edrpou: company.edrpou || model.edrpou,
    fullName: company.fullName || model.fullName,
    shortName: company.shortName || model.shortName,
    address: company.address || model.address,
    postalCode: company.postalCode || model.postalCode,
    headName: company.headName || model.headName,
  };
}

/** Name for lists and selects: the short name if set. */
export const legalEntityName = (e: Pick<LegalEntitySummary, 'shortName' | 'fullName'>) =>
  e.shortName || e.fullName;

export const legalEntityOptions = (entities: LegalEntitySummary[]): SelectOption[] =>
  entities.map((e) => ({ value: e.id, label: legalEntityName(e), hint: `ЄДРПОУ ${e.edrpou}` }));

/** «50», «33,5», «12.25» → a number; '' or not a number — null. */
export function parsePercent(text: string): number | null {
  const v = text.trim().replace(',', '.');
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Places under the quota: percent of the base, rounded down (the same rule as the server). */
export function quotaPlaces(percent: number | null, base: number): number | null {
  if (percent === null) return null;
  return Math.floor((base * Math.round(percent * 100)) / 10_000);
}

/** 33.5 → «33,5» (Ukrainian decimal comma). */
export function percentText(percent: number): string {
  return String(percent).replace('.', ',');
}

/** «1 юридична особа», «3 юридичні особи», «5 юридичних осіб», «12 юридичних осіб». */
export function legalEntitiesCount(n: number): string {
  const tens = n % 100;
  const ones = n % 10;
  const words =
    tens >= 11 && tens <= 14
      ? 'юридичних осіб'
      : ones === 1
        ? 'юридична особа'
        : ones >= 2 && ones <= 4
          ? 'юридичні особи'
          : 'юридичних осіб';
  return `${n} ${words}`;
}

/** The rows of «Юридична особа» (read-only): the requisites, the address with its index, the head. */
export function entityInfoRows(e: LegalEntityInfo): InfoRow[] {
  const address = [e.postalCode, e.address]
    .map((p) => p.trim())
    .filter(Boolean)
    .join(', ');
  const head = [e.headPosition, e.headName]
    .map((p) => p.trim())
    .filter(Boolean)
    .join(' — ');
  return [
    { label: 'Повна назва', value: e.fullName },
    { label: 'Скорочена назва', value: e.shortName },
    { label: 'Код ЄДРПОУ', value: e.edrpou },
    { label: 'Адреса', value: address },
    { label: 'Телефон', value: e.phone },
    { label: 'Email', value: e.email },
    { label: 'Керівник', value: head },
  ];
}
