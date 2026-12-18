import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  BankLinkForm,
  BankRunView,
  BankStatusView,
  BankTxView,
  BillingSettingsView,
  InvoiceView,
  ContractMailKind,
  ServiceContractParty,
  ServiceContractView,
  VendorContractRow,
  VendorContractsView,
  VendorEntityRow,
  VendorInvoiceRequest,
  VendorSubscriptionRow,
} from '../interfaces/subscription.interface';

/** The vendor: prices and requisites, subscriptions of the clients, invoices. */
@Injectable({ providedIn: 'root' })
export class VendorBillingService {
  private readonly http = inject(HttpClient);

  settings() {
    return this.http.get<BillingSettingsView>('api/billing/settings');
  }

  saveSettings(body: Omit<BillingSettingsView, 'ready'>) {
    return firstValueFrom(this.http.put<BillingSettingsView>('api/billing/settings', body));
  }

  subscriptions() {
    return this.http.get<VendorSubscriptionRow[]>('api/billing/subscriptions');
  }

  invoices() {
    return this.http.get<InvoiceView[]>('api/billing/invoices');
  }

  /** Every legal entity and whether it pays in the module. */
  entities() {
    return this.http.get<VendorEntityRow[]>('api/billing/entities');
  }

  /** On — the legal entity pays here (a free period from today); off — by a separate agreement. */
  setRequired(id: string, required: boolean) {
    return firstValueFrom(
      this.http.post<VendorEntityRow>(`api/billing/entities/${id}/required`, { required }),
    );
  }

  extendTrial(id: string, until: string) {
    return firstValueFrom(
      this.http.post<VendorSubscriptionRow>(`api/billing/subscriptions/${id}/trial`, { until }),
    );
  }

  issueInvoice(id: string, body: VendorInvoiceRequest) {
    return firstValueFrom(
      this.http.post<InvoiceView>(`api/billing/subscriptions/${id}/invoices`, body),
    );
  }

  markPaid(id: string, paidAt?: string) {
    return firstValueFrom(
      this.http.post<InvoiceView>(`api/billing/invoices/${id}/paid`, paidAt ? { paidAt } : {}),
    );
  }

  cancel(id: string) {
    return firstValueFrom(this.http.post<InvoiceView>(`api/billing/invoices/${id}/cancel`, {}));
  }

  /** The invoice by mail to the heads of its legal entity. */
  sendInvoice(id: string) {
    return firstValueFrom(
      this.http.post<{ sentTo: number; invoice: InvoiceView }>(
        `api/billing/invoices/${id}/send`,
        {},
      ),
    );
  }

  /** The reading of the bank: connected or not, the last readings, the payments not recognised. */
  bank() {
    return firstValueFrom(this.http.get<BankStatusView>('api/billing/bank'));
  }

  syncNow() {
    return firstValueFrom(this.http.post<BankRunView>('api/billing/bank/sync', {}));
  }

  upload(file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return firstValueFrom(this.http.post<BankRunView>('api/billing/bank/statement', body));
  }

  link(txId: string, form: BankLinkForm) {
    return firstValueFrom(
      this.http.post<BankTxView>(`api/billing/bank/transactions/${txId}/link`, form),
    );
  }

  ignore(txId: string, note: string) {
    return firstValueFrom(
      this.http.post<BankTxView>(`api/billing/bank/transactions/${txId}/ignore`, { note }),
    );
  }

  /** The signed documents of the legal entities and their letters to the vendor. */
  contracts() {
    return this.http.get<VendorContractsView>('api/billing/contracts');
  }

  /** «Надіслати ще раз»: a new letter with the signed document (an earlier one stays in the history). */
  resendContract(kind: ContractMailKind, id: string) {
    return firstValueFrom(
      this.http.post<VendorContractRow>(`api/billing/contracts/${kind}/${id}/resend`, {}),
    );
  }

  /** The bilateral service contracts (newest first). */
  serviceContracts() {
    return this.http.get<ServiceContractView[]>('api/billing/service-contracts');
  }

  /** «Додати договір», step 1: the final PDF with the legal entity, the number and the date. */
  createServiceContract(form: FormData) {
    return firstValueFrom(
      this.http.post<ServiceContractView>('api/billing/service-contracts', form),
    );
  }

  /** «Скасувати» a contract not signed by both yet — its number is free again. */
  cancelServiceContract(id: string) {
    return firstValueFrom(this.http.delete<void>(`api/billing/service-contracts/${id}`));
  }

  /** Steps 2 and 3: a party's .p7s, checked by the server against the stored PDF. */
  addContractSignature(id: string, party: ServiceContractParty, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return firstValueFrom(
      this.http.post<ServiceContractView>(
        `api/billing/service-contracts/${id}/signatures/${party}`,
        body,
      ),
    );
  }

  /** The .zip with the signed document and its signature(s) (.p7s). */
  contractUrl(kind: ContractMailKind, id: string) {
    return `api/billing/contracts/${kind}/${id}/download`;
  }

  invoiceUrl(id: string) {
    return `api/subscription/invoices/${id}/docx`;
  }
}
