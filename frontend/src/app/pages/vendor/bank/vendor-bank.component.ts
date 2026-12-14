import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BANK_TABLE_HEADERS } from '../../../shared/constants/billing-table.constants';
import type { BankRunView, BankTxView } from '../../../shared/interfaces/subscription.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { money } from '../../../shared/utils/money.utils';
import {
  UiButtonComponent,
  UiConfirmService,
  UiIconComponent,
  UiMenuComponent,
  UiToastService,
} from '@mr/ui';

/**
 * «Оплати з банку» of the vendor: the statement of the bank is read by itself twice a working day (9:00 — the day
 * before and the days off, 17:00 — today); what it could not recognise waits here — tie it to a legal entity for
 * some months, or mark it «не за модуль». No bank yet — the statement file, the same matching.
 */
@Component({
  selector: 'app-vendor-bank',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiIconComponent, UaDatePipe, UiButtonComponent, UiMenuComponent],
  templateUrl: './vendor-bank.component.html',
})
export class VendorBankComponent {
  private readonly api = inject(VendorBillingService);
  private readonly confirm = inject(UiConfirmService);
  private readonly toast = inject(UiToastService);

  protected readonly bank = resource({ loader: () => this.api.bank() });
  /** The legal entities that pay here — to tie a payment to. */
  protected readonly subscriptions = resource({
    loader: () => firstValueFrom(this.api.subscriptions()),
  });
  protected readonly entities = computed(() =>
    (this.subscriptions.hasValue() ? this.subscriptions.value() : [])
      .filter((s) => !!s.legalEntityId)
      .map((s) => ({ id: s.legalEntityId!, name: s.entityName, code: s.entityCode })),
  );
  protected readonly linkTo = signal<Record<string, { entity: string; months: number }>>({});
  protected readonly busy = signal<string | null>(null);
  protected readonly money = money;
  protected readonly cols = BANK_TABLE_HEADERS;

  protected runText(r: BankRunView): string {
    const at = new Date(r.startedAt).toLocaleString('uk-UA', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Kyiv',
    });
    const head = `${at} · ${r.source === 'file' ? 'файл' : 'банк'}`;
    if (r.error) return `${head} · ${r.error}`;
    const parts = [`нових ${r.added}`, `зараховано ${r.matched}`];
    if (r.unmatched) parts.push(`чекають ${r.unmatched}`);
    if (r.renewed) parts.push(`рахунків на продовження ${r.renewed}`);
    return `${head} · ${parts.join(', ')}`;
  }

  protected linkOf(tx: BankTxView) {
    return this.linkTo()[tx.id] ?? { entity: tx.legalEntityId ?? '', months: 1 };
  }

  protected setLink(tx: BankTxView, key: 'entity' | 'months', event: Event) {
    const raw = (event.target as HTMLInputElement | HTMLSelectElement).value;
    const current = this.linkOf(tx);
    this.linkTo.update((m) => ({
      ...m,
      [tx.id]: {
        ...current,
        [key]: key === 'months' ? Math.max(1, Math.min(36, Number(raw) || 1)) : raw,
      },
    }));
  }

  private async run(key: string, action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(key);
    try {
      await action();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося виконати'));
    } finally {
      this.busy.set(null);
    }
  }

  private report(run: BankRunView, what: string) {
    if (run.error) this.toast.error(`Банк не відповів: ${run.error}`);
    else
      this.toast.success(
        `${what}: нових оплат ${run.added}, зараховано ${run.matched}, чекають ${run.unmatched}`,
      );
  }

  protected syncNow() {
    return this.run('sync', async () => {
      this.report(await this.api.syncNow(), 'Виписку прочитано');
      this.bank.reload();
      this.subscriptions.reload();
    });
  }

  protected upload(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    return this.run('upload', async () => {
      this.report(await this.api.upload(file), `Виписку «${file.name}» прочитано`);
      this.bank.reload();
      this.subscriptions.reload();
    });
  }

  /** The «⋯» menu of a payment: tie it to the chosen legal entity, or (last) mark it «не за модуль». */
  protected txActions(tx: BankTxView): MenuAction[] {
    const busy = !!this.busy();
    const hint = busy ? 'Виконується…' : undefined;
    const target = this.linkOf(tx);
    return [
      {
        label: 'Зарахувати',
        icon: 'check',
        disabled: busy,
        hint: hint ?? (target.entity ? `На ${target.months} міс.` : 'Спершу оберіть юрособу'),
        run: () => this.linkTx(tx),
      },
      {
        label: 'Не за модуль',
        icon: 'x',
        danger: true,
        disabled: busy,
        hint: hint ?? 'Прибрати зі списку, нічого не оплатить',
        run: () => this.ignoreTx(tx),
      },
    ];
  }

  protected async linkTx(tx: BankTxView) {
    const target = this.linkOf(tx);
    if (!target.entity) {
      this.toast.error('Оберіть юрособу, за яку ця оплата');
      return;
    }
    const name = this.entities().find((e) => e.id === target.entity)?.name ?? '';
    const ok = await this.confirm.confirm({
      title: `Зарахувати ${money(tx.amount)} грн від ${tx.payerName || 'платника'}?`,
      text: `Юрособі «${name}» буде виставлено й одразу оплачено рахунок на ${target.months} міс. — доступ подовжиться.`,
      confirmLabel: 'Зарахувати оплату',
    });
    if (!ok) return;
    await this.run(tx.id, async () => {
      await this.api.link(tx.id, { legalEntityId: target.entity, months: target.months });
      this.toast.success('Оплату зараховано');
      this.bank.reload();
      this.subscriptions.reload();
    });
  }

  protected async ignoreTx(tx: BankTxView) {
    const ok = await this.confirm.confirm({
      title: 'Це оплата не за «Військовий облік»?',
      text: `${money(tx.amount)} грн від ${tx.payerName || 'платника'} зникне зі списку й нічого не оплатить.`,
      confirmLabel: 'Не за модуль',
      tone: 'warning',
    });
    if (!ok) return;
    await this.run(tx.id, async () => {
      await this.api.ignore(tx.id, 'не за модуль');
      this.bank.reload();
    });
  }
}
