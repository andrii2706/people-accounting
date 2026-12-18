import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import {
  CONTRACT_KIND_LABELS,
  CONTRACT_MAIL_LABELS,
  CONTRACT_MAIL_MAX_ATTEMPTS,
  CONTRACT_MAIL_TONES,
  CONTRACT_ZIP_PREFIX,
  INVOICE_STATUS_LABELS,
  PLAN_LABELS,
  SUBSCRIPTION_STATE_LABELS,
} from '../../../shared/constants/subscription.constants';
import {
  INVOICE_FALLBACK_NAME,
  INVOICE_TABLE_HEADERS,
  VENDOR_SUBSCRIPTIONS_HEADERS,
} from '../../../shared/constants/billing-table.constants';
import type {
  InvoiceView,
  VendorBillingData,
  ServiceContractView,
  VendorContractRow,
  VendorSubscriptionRow,
} from '../../../shared/interfaces/subscription.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { isoToDisplay, kyivDate } from '../../../shared/utils/date.utils';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { money } from '../../../shared/utils/money.utils';
import { parsePrice } from '../../../shared/utils/pricing.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import {
  UiAlertComponent,
  UiButtonComponent,
  UiConfirmService,
  UiDateInputComponent,
  UiIconComponent,
  UiMenuComponent,
  UiToastService,
} from '@mr/ui';

/**
 * The vendor: who signed up, their plan and term; a longer free period, an invoice by hand (Enterprise),
 * «оплачено» — that extends the access of the client.
 */
@Component({
  selector: 'app-vendor-subscriptions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UaDatePipe,
    UiAlertComponent,
    UiDateInputComponent,
    UiIconComponent,
    UiMenuComponent,
    UiButtonComponent,
  ],
  templateUrl: './vendor-subscriptions.component.html',
})
export class VendorSubscriptionsComponent {
  private readonly dialogs = inject(UiConfirmService);
  private readonly service = inject(VendorBillingService);
  private readonly toast = inject(UiToastService);
  protected readonly files = inject(FileDownloadService);
  private readonly refresh = injectRouteRefresh();

  /** vendorSubscriptionsResolver */
  readonly data = input.required<VendorBillingData>();
  /** ?entity=… — the link in the letter with a signed contract: that legal entity is highlighted. */
  readonly entity = input<string>();

  protected readonly planLabels = PLAN_LABELS;
  protected readonly stateLabels = SUBSCRIPTION_STATE_LABELS;
  protected readonly statusLabels = INVOICE_STATUS_LABELS;
  protected readonly money = money;
  protected readonly subCols = VENDOR_SUBSCRIPTIONS_HEADERS;
  protected readonly invCols = INVOICE_TABLE_HEADERS;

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

  protected readonly contracts = computed(() => this.data().contracts);
  /** Service contracts still waiting for a signature — «Продовжити» opens «Додати договір» on them. */
  protected readonly draftContracts = computed(() =>
    this.data().serviceContracts.filter((c) => c.status === 'DRAFT'),
  );
  protected readonly isoToDisplay = isoToDisplay;
  protected readonly kindLabels = CONTRACT_KIND_LABELS;
  protected readonly mailLabels = CONTRACT_MAIL_LABELS;
  protected readonly mailTones = CONTRACT_MAIL_TONES;
  protected readonly maxAttempts = CONTRACT_MAIL_MAX_ATTEMPTS;
  protected readonly kyivDate = kyivDate;

  protected select(row: VendorSubscriptionRow) {
    this.selectedId.set(this.selectedId() === row.id ? null : row.id);
    this.trialUntil.set(row.trialUntil);
    this.months.set(row.plan === 'YEARLY' ? '12' : '1');
    this.total.set('');
    this.description.set('');
  }

  /** Opens the row's panel (trial date, manual invoice) — without closing it when it is open already. */
  protected open(row: VendorSubscriptionRow) {
    if (this.selectedId() !== row.id) this.select(row);
  }

  /**
   * The «⋯» menu of a subscription: the trial and a manual invoice open the row's panel; the payment in the
   * module is turned on / off right from the menu (off — after a confirmation, last).
   */
  protected subscriptionActions(row: VendorSubscriptionRow): MenuAction[] {
    const busy = this.busy();
    const hint = busy ? 'Виконується…' : undefined;
    const actions: MenuAction[] = [
      {
        label: 'Пробний період',
        icon: 'calendar',
        hint: 'Змінити дату закінчення',
        run: () => this.open(row),
      },
      {
        label: 'Рахунок вручну',
        icon: 'fileText',
        hint: 'Enterprise, особливі умови',
        run: () => this.open(row),
      },
    ];
    if (row.legalEntityId)
      actions.push(
        row.billingRequired
          ? {
              label: 'Вимкнути оплату',
              icon: 'x',
              danger: true,
              disabled: busy,
              hint: hint ?? 'Працюватиме за окремим договором',
              run: () => this.setRequired(row, false),
            }
          : {
              label: 'Увімкнути оплату знову',
              icon: 'check',
              disabled: busy,
              hint,
              run: () => this.setRequired(row, true),
            },
      );
    return actions;
  }

  private async run<T>(action: () => Promise<T>, done: string | ((result: T) => string)) {
    this.busy.set(true);
    try {
      const result = await action();
      this.toast.success(typeof done === 'string' ? done : done(result));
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
    const url = this.invoiceUrl(inv.id);
    const busy = this.busy();
    const hint = busy ? 'Виконується…' : undefined;
    const actions: MenuAction[] = [
      {
        label: 'Рахунок .docx',
        icon: 'download',
        disabled: this.files.busy() === url,
        hint: this.files.busy() === url ? 'Завантажується…' : undefined,
        run: () => this.files.download(url, INVOICE_FALLBACK_NAME),
      },
    ];
    if (inv.status === 'ISSUED')
      actions.push(
        {
          label: 'Надіслати керівникам юрособи',
          icon: 'mail',
          disabled: busy,
          hint,
          run: () => this.send(inv),
        },
        {
          label: 'Позначити оплаченим',
          icon: 'check',
          disabled: busy,
          hint,
          run: () => this.markPaid(inv),
        },
        {
          label: 'Скасувати рахунок',
          icon: 'x',
          danger: true,
          disabled: busy,
          hint,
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

  // ── signed contracts ─────────────────────────────────────────────────────────────────────────────────────────

  protected draftState(c: ServiceContractView): string {
    const customer = c.customerSigned ? 'є підпис замовника' : 'немає підпису замовника';
    const vendor = c.vendorSigned ? 'є ваш підпис' : 'немає вашого підпису';
    return `${customer}, ${vendor}`;
  }

  /** A wrong upload (PDF, number or date): the draft goes, its number is free again. */
  protected async cancelContract(c: ServiceContractView) {
    const ok = await this.dialogs.confirm({
      title: `Скасувати договір № ${c.number}?`,
      text: `${c.entityName}: договір і додані підписи зникнуть зі списку. Номер можна буде використати знову.`,
      confirmLabel: 'Скасувати договір',
      cancelLabel: 'Залишити',
      tone: 'danger',
    });
    if (!ok) return;
    await this.run(
      () => this.service.cancelServiceContract(c.id),
      `Договір № ${c.number} скасовано`,
    );
  }

  protected contractUrl(row: VendorContractRow) {
    return row.sourceId ? this.service.contractUrl(row.kind, row.sourceId) : '';
  }

  /** The .zip with the signed document and its .p7s, as stored. */
  protected downloadContract(row: VendorContractRow) {
    if (!row.sourceId) return;
    void this.files.download(
      this.contractUrl(row),
      `${CONTRACT_ZIP_PREFIX[row.kind]}-${row.edrpou}.zip`,
    );
  }

  /** A new letter with the document; the earlier one stays in the history. */
  protected resendContract(row: VendorContractRow) {
    const id = row.sourceId;
    if (!id) return;
    void this.run(
      () => this.service.resendContract(row.kind, id),
      (r) =>
        r.mail?.status === 'SENT'
          ? `${row.entityName}: документ надіслано на пошту`
          : `${row.entityName}: лист у черзі — піде, щойно запрацює пошта`,
    );
  }

  protected invoiceUrl(id: string) {
    return this.service.invoiceUrl(id);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
