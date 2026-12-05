import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  INVOICE_STATUS_LABELS,
  PAYMENTS_PAGE_TITLE,
} from '../../../shared/constants/subscription.constants';
import { INVOICE_FALLBACK_NAME } from '../../../shared/constants/billing-table.constants';
import type { InvoiceDetail } from '../../../shared/interfaces/subscription.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { AccountService } from '../../../shared/services/account.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { invoiceParty, invoicePurpose } from '../../../shared/utils/payments.utils';
import { money } from '../../../shared/utils/money.utils';
import { UiButtonComponent, UiIconComponent } from '@mr/ui';

/**
 * One invoice as a page to print or save as PDF (the browser's «Зберегти як PDF»): the supplier, the payer, the
 * service, the totals, the term, the purpose of the payment — and the payment orders that paid it. The frame of the
 * page is not printed.
 */
@Component({
  selector: 'app-invoice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, UaDatePipe, UiButtonComponent, UiIconComponent],
  templateUrl: './invoice.component.html',
})
export class InvoiceComponent {
  private readonly account = inject(AccountService);
  private readonly files = inject(FileDownloadService);
  private readonly document = inject(DOCUMENT);

  /** invoiceResolver */
  readonly invoice = input.required<InvoiceDetail>();

  protected readonly money = money;
  protected readonly back = PAYMENTS_PAGE_TITLE;
  protected readonly seller = computed(() => invoiceParty(this.invoice().seller));
  protected readonly purpose = computed(() => invoicePurpose(this.invoice()));
  protected readonly statusText = computed(() => {
    const i = this.invoice();
    return i.overdue ? 'прострочено' : INVOICE_STATUS_LABELS[i.status];
  });
  protected readonly docxBusy = computed(
    () => this.files.busy() === this.account.invoiceUrl(this.invoice().id),
  );

  /** The browser prints the page; «Зберегти як PDF» in its window gives the PDF. */
  protected print() {
    this.document.defaultView?.print();
  }

  protected docx() {
    void this.files.download(this.account.invoiceUrl(this.invoice().id), INVOICE_FALLBACK_NAME);
  }
}
