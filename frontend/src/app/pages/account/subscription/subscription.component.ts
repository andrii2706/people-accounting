import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  BANK_AUTO_TEXT,
  BANK_MANUAL_TEXT,
  INVOICE_STATUS_LABELS,
  PLAN_LABELS,
  SUBSCRIPTION_STATE_LABELS,
} from '../../../shared/constants/subscription.constants';
import {
  INVOICE_FALLBACK_NAME,
  INVOICE_TABLE_HEADERS,
} from '../../../shared/constants/billing-table.constants';
import type {
  InvoiceView,
  SubscriptionView,
} from '../../../shared/interfaces/subscription.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { AccountService } from '../../../shared/services/account.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { money } from '../../../shared/utils/money.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import {
  UiButtonComponent,
  UiButtonLinkDirective,
  UiIconComponent,
  UiMenuComponent,
  UiToastService,
} from '@mr/ui';

/**
 * «Оплата»: the term of access, the plan, the invoice to pay (the .docx, by mail to the accountant), every invoice
 * and whether it is paid — the bank statement pays them by itself twice a working day.
 */
@Component({
  selector: 'app-subscription',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiIconComponent,
    RouterLink,
    UaDatePipe,
    UiButtonComponent,
    UiButtonLinkDirective,
    UiMenuComponent,
  ],
  templateUrl: './subscription.component.html',
})
export class SubscriptionComponent {
  private readonly account = inject(AccountService);
  private readonly toast = inject(UiToastService);
  private readonly router = inject(Router);
  private readonly files = inject(FileDownloadService);
  private readonly refresh = injectRouteRefresh();

  /** subscriptionResolver */
  readonly data = input.required<SubscriptionView>();

  protected readonly planLabels = PLAN_LABELS;
  protected readonly stateLabels = SUBSCRIPTION_STATE_LABELS;
  protected readonly statusLabels = INVOICE_STATUS_LABELS;
  protected readonly money = money;
  protected readonly cols = INVOICE_TABLE_HEADERS;
  protected readonly issuing = signal(false);
  protected readonly sendTo = signal('');
  protected readonly sending = signal(false);
  protected readonly bankAutoText = BANK_AUTO_TEXT;
  protected readonly bankManualText = BANK_MANUAL_TEXT;

  protected readonly openInvoice = computed(() =>
    this.data().invoices.find((i) => i.status === 'ISSUED'),
  );
  /** Work is allowed: in trial or paid. */
  /** Back to work: the access is open — the trial, paid, or no payment in the module at all. */
  protected readonly canWork = computed(
    () => !this.data().required || ['TRIAL', 'ACTIVE'].includes(this.data().state),
  );
  /** A new invoice makes sense: a fixed plan, no unpaid one, the requisites are there. */
  protected readonly canRenew = computed(() => {
    const d = this.data();
    return (
      d.canManage && d.sellerReady && !!d.plan && d.plan !== 'ENTERPRISE' && !this.openInvoice()
    );
  });

  protected invoiceUrl(id: string) {
    return this.account.invoiceUrl(id);
  }

  /** The «⋯» menu of an invoice: its .docx (the server's error is shown, not saved as a file). */
  protected invoiceActions(inv: InvoiceView): MenuAction[] {
    const url = this.invoiceUrl(inv.id);
    const busy = this.files.busy() === url;
    return [
      {
        label: 'Рахунок .docx',
        icon: 'download',
        disabled: busy,
        hint: busy ? 'Завантажується…' : 'Рахунок на оплату',
        run: () => this.files.download(url, INVOICE_FALLBACK_NAME),
      },
    ];
  }

  protected async renew() {
    this.issuing.set(true);
    try {
      const invoice = await this.account.renew();
      this.toast.success(`Рахунок № ${invoice.number} сформовано`);
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося сформувати рахунок'));
    } finally {
      this.issuing.set(false);
    }
  }

  /** «29.11.2026, 14:05». */
  protected sentText(iso: string): string {
    return new Date(iso).toLocaleString('uk-UA', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Kyiv',
    });
  }

  /** The invoice by mail with its .docx — to the accountant, or (empty) to the heads of the legal entity. */
  protected async send(id: string, event: Event) {
    event.preventDefault();
    if (this.sending()) return;
    this.sending.set(true);
    try {
      const res = await this.account.sendInvoice(id, this.sendTo());
      this.toast.success(
        this.sendTo().trim()
          ? `Рахунок надіслано на ${this.sendTo().trim()}`
          : `Рахунок надіслано керівникам юрособи (${res.sentTo})`,
      );
      this.sendTo.set('');
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося надіслати рахунок'));
    } finally {
      this.sending.set(false);
    }
  }

  protected async toWork() {
    this.account.forget();
    await this.router.navigateByUrl('/');
  }
}
