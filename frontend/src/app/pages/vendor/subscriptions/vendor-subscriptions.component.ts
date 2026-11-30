import { ConfirmService } from '../../../shared/services/confirm.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DateInputComponent } from '../../../shared/components/date-input/date-input.component';
import { ActionsMenuComponent } from '../../../shared/components/actions-menu/actions-menu.component';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import {
  INVOICE_STATUS_LABELS,
  PLAN_LABELS,
  SUBSCRIPTION_STATE_LABELS,
} from '../../../shared/constants/subscription.constants';
import type {
  InvoiceView,
  VendorBillingData,
  VendorSubscriptionRow,
} from '../../../shared/interfaces/subscription.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { ToastService } from '../../../shared/services/toast.service';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { money } from '../../../shared/utils/money.utils';
import { parsePrice } from '../../../shared/utils/pricing.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import { UiBusyDirective } from '@mr/ui';

/**
 * The vendor: who signed up, their plan and term; a longer free period, an invoice by hand (Enterprise),
 * «оплачено» — that extends the access of the client.
 */
@Component({
  selector: 'app-vendor-subscriptions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiBusyDirective, UaDatePipe, DateInputComponent, ActionsMenuComponent],
  templateUrl: './vendor-subscriptions.component.html',
})
export class VendorSubscriptionsComponent {
  private readonly dialogs = inject(ConfirmService);
  private readonly service = inject(VendorBillingService);
  private readonly toast = inject(ToastService);
  private readonly refresh = injectRouteRefresh();

  /** vendorSubscriptionsResolver */
  readonly data = input.required<VendorBillingData>();

  protected readonly planLabels = PLAN_LABELS;
  protected readonly stateLabels = SUBSCRIPTION_STATE_LABELS;
  protected readonly statusLabels = INVOICE_STATUS_LABELS;
  protected readonly money = money;

  protected readonly selectedId = signal<string | null>(null);
  protected readonly trialUntil = signal('');
  protected readonly months = signal('1');
  protected readonly total = signal('');
  protected readonly description = signal('');
  protected readonly busy = signal(false);
  /** Legal entities that do not pay here yet — the vendor may turn the payment on. */
  protected readonly notPaying = computed(() =>
    this.data().entities.filter((e) => !e.billingRequired),
  );
  protected readonly entityToBill = signal('');

  protected select(row: VendorSubscriptionRow) {
    this.selectedId.set(this.selectedId() === row.id ? null : row.id);
    this.trialUntil.set(row.trialUntil);
    this.months.set(row.plan === 'YEARLY' ? '12' : '1');
    this.total.set('');
    this.description.set('');
  }

  private async run(action: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await action();
      this.toast.success(done);
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося виконати дію'));
    } finally {
      this.busy.set(false);
    }
  }

  protected turnOn() {
    const id = this.entityToBill();
    const entity = this.notPaying().find((e) => e.id === id);
    if (!entity) {
      this.toast.error('Оберіть юрособу');
      return;
    }
    void this.run(async () => {
      await this.service.setRequired(id, true);
      this.entityToBill.set('');
    }, `${entity.name}: оплату в модулі увімкнено — керівник бачить «Оплата»`);
  }

  protected async setRequired(row: VendorSubscriptionRow, required: boolean) {
    if (!row.legalEntityId) return;
    if (!required) {
      const ok = await this.dialogs.confirm({
        title: `Вимкнути оплату для ${row.entityName}?`,
        text: 'Юрособа працюватиме за окремим договором: доступ не закриватиметься, нові рахунки не формуватимуться. Виставлені рахунки лишаються.',
        confirmLabel: 'Вимкнути оплату',
        cancelLabel: 'Залишити',
        tone: 'danger',
      });
      if (!ok) return;
    }
    void this.run(
      () => this.service.setRequired(row.legalEntityId!, required),
      required ? 'Оплату в модулі увімкнено' : 'Оплату в модулі вимкнено',
    );
  }

  protected extendTrial(row: VendorSubscriptionRow) {
    const until = this.trialUntil();
    if (!until) return;
    void this.run(() => this.service.extendTrial(row.id, until), 'Пробний період змінено');
  }

  protected issue(row: VendorSubscriptionRow) {
    const total = parsePrice(this.total());
    const months = Number(this.months());
    if (total === null || Number.isNaN(total) || total < 1) {
      this.toast.error('Вкажіть суму, грн');
      return;
    }
    if (!Number.isInteger(months) || months < 1 || months > 36) {
      this.toast.error('Місяців — від 1 до 36');
      return;
    }
    void this.run(
      () =>
        this.service.issueInvoice(row.id, {
          months,
          total,
          description: this.description().trim(),
        }),
      'Рахунок виставлено',
    );
  }

  /** The «⋯» menu of an invoice: the file always; paid / cancelled — while it is issued. */
  protected invoiceActions(inv: InvoiceView): MenuAction[] {
    const actions: MenuAction[] = [
      { label: 'Рахунок .docx', icon: 'download', href: this.invoiceUrl(inv.id) },
    ];
    if (inv.status === 'ISSUED')
      actions.push(
        {
          label: 'Надіслати керівникам юрособи',
          icon: 'mail',
          disabled: this.busy(),
          run: () => this.send(inv),
        },
        {
          label: 'Позначити оплаченим',
          icon: 'check',
          disabled: this.busy(),
          run: () => this.markPaid(inv),
        },
        {
          label: 'Скасувати рахунок',
          icon: 'x',
          danger: true,
          disabled: this.busy(),
          run: () => this.cancel(inv),
        },
      );
    return actions;
  }

  protected send(inv: InvoiceView) {
    void this.run(
      () => this.service.sendInvoice(inv.id),
      `Рахунок № ${inv.number} надіслано керівникам юрособи`,
    );
  }

  protected markPaid(inv: InvoiceView) {
    void this.run(
      () => this.service.markPaid(inv.id),
      `Рахунок № ${inv.number} оплачено — доступ продовжено`,
    );
  }

  protected async cancel(inv: InvoiceView) {
    const ok = await this.dialogs.confirm({
      title: `Скасувати рахунок № ${inv.number}?`,
      text: 'Рахунок не можна буде оплатити; за потреби виставте новий.',
      confirmLabel: 'Скасувати рахунок',
      cancelLabel: 'Залишити',
      tone: 'danger',
    });
    if (!ok) return;
    void this.run(() => this.service.cancel(inv.id), `Рахунок № ${inv.number} скасовано`);
  }

  protected invoiceUrl(id: string) {
    return this.service.invoiceUrl(id);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
