import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import {
  disabled,
  form,
  FormField,
  maxLength,
  pattern,
  readonly,
  required,
  submit,
} from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import {
  EMPTY_HR_FORM,
  HR_1C_PROCESSOR_URLS,
  HR_ACTION_ORDER,
  HR_ACTION_TEXT,
  HR_FETCH_RULE,
  HR_FETCH_STATUS_TEXT,
  HR_FETCH_TEXT_MAX,
  HR_MODE_TEXT,
  HR_POLICY_OPTIONS,
  HR_SOURCE_LABELS,
  HR_STATUS_TEXT,
  HR_SYSTEM_OPTIONS,
  HR_TOKEN_DAYS_OPTIONS,
} from '../../../shared/constants/hr-sync.constants';
import { HR_SYNC_TABLE_HEADERS } from '../../../shared/constants/settings-table.constants';
import type {
  HrBatchItem,
  HrBatchView,
  HrFetchDecision,
  HrFetchRequestView,
  HrItemAction,
  HrMilitaryPolicy,
  HrODataCheck,
  HrSyncForm,
  HrSyncMode,
  HrSyncPageData,
  HrSystem,
} from '../../../shared/interfaces/hr-sync.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { HrSyncService } from '../../../shared/services/hr-sync.service';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { apiErrorMessage, formSubmitErrors } from '../../../shared/utils/api-error.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import {
  hrBatchTime,
  hrCountsText,
  hrFetchDay,
  hrFetchLocked,
} from '../../../shared/utils/hr-sync.utils';
import {
  type MenuAction,
  UiBadgeComponent,
  UiButtonComponent,
  UiButtonLinkDirective,
  UiConfirmService,
  UiFormFieldComponent,
  UiIconComponent,
  UiMenuComponent,
  UiModalComponent,
  UiPageHeaderComponent,
  UiPasswordInputComponent,
  UiSelectComponent,
  UiSkeletonListComponent,
  UiToastService,
} from '@mr/ui';

/**
 * «Налаштування → Юрособа → Інтеграція з 1С»: where the employees come from (1C sends them with a key, or we
 * read the published base), what is done with them, and the deliveries — with a review before applying.
 * The data of 1C are taken ONCE: after the fetch the page shows the lock, the form of a request for a repeat
 * fetch and the history of the requests; the director (or the main administrator) approves or rejects them.
 */
@Component({
  selector: 'app-hr-sync',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiPasswordInputComponent,
    UiPageHeaderComponent,
    FormField,
    UiFormFieldComponent,
    UiIconComponent,
    UiSelectComponent,
    RouterLink,
    UaDatePipe,
    UiButtonComponent,
    UiButtonLinkDirective,
    UiBadgeComponent,
    UiMenuComponent,
    UiModalComponent,
    UiSkeletonListComponent,
  ],
  templateUrl: './hr-sync.component.html',
})
export class HrSyncComponent {
  private readonly service = inject(HrSyncService);
  private readonly toast = inject(UiToastService);
  private readonly confirm = inject(UiConfirmService);
  private readonly refresh = injectRouteRefresh();
  private readonly notifyError = (message: string) => this.toast.error(message);
  protected readonly auth = inject(AuthService);

  /** hrSyncResolver */
  readonly data = input.required<HrSyncPageData>();

  protected readonly systemOptions = HR_SYSTEM_OPTIONS;
  protected readonly policyOptions = HR_POLICY_OPTIONS;
  protected readonly modeText = HR_MODE_TEXT;
  protected readonly modes: HrSyncMode[] = ['PUSH', 'ODATA', 'FILE'];
  protected readonly nowIso = () => new Date().toISOString();
  protected readonly rule = HR_FETCH_RULE;
  protected readonly reasonMax = HR_FETCH_TEXT_MAX;
  protected readonly requestStatus = HR_FETCH_STATUS_TEXT;
  protected readonly day = hrFetchDay;
  /** What the next fetch needs: nothing (the first one), a request, the decision of the director, or it is approved. */
  protected readonly fetchState = computed(() => this.data().settings.fetchState);
  /** The data were taken: 1C gives nothing more without an approval of the director. */
  protected readonly done = computed(() => this.fetchState() !== 'FREE');
  /** 1C may send / we may read now: the first fetch or an approved repeat. */
  protected readonly canFetch = computed(
    () => this.fetchState() === 'FREE' || this.fetchState() === 'APPROVED',
  );
  /** The director starts a repeat fetch himself — after an explicit confirmation in the dialog. */
  protected readonly isDirector = this.auth.isDirector;
  /** Requests waiting for the decision of the signed-in user. */
  protected readonly toDecide = computed(() => this.data().requests.filter((r) => r.canDecide));
  /** The key ends within 30 days — time to issue a new one and put it into 1C. */
  protected readonly tokenEndsSoon = computed(() => {
    const until = this.data().settings.tokenExpiresAt;
    return !!until && Date.parse(until) - Date.now() < 30 * 24 * 3600_000;
  });
  protected readonly statusText = HR_STATUS_TEXT;
  protected readonly sourceLabels = HR_SOURCE_LABELS;
  protected readonly actionText = HR_ACTION_TEXT;
  protected readonly cols = HR_SYNC_TABLE_HEADERS;
  protected readonly processorUrls = HR_1C_PROCESSOR_URLS;
  protected readonly countsText = hrCountsText;
  protected readonly time = hrBatchTime;

  /** Only the managers of the legal entity change the connection; HR sees it and works with the deliveries. */
  protected readonly canConfigure = this.auth.isEntityManager;

  protected readonly model = linkedSignal<HrSyncForm>(() => {
    const s = this.data().settings;
    if (!s.configured) return { ...EMPTY_HR_FORM };
    return {
      system: s.system,
      mode: s.mode,
      odataUrl: s.odataUrl,
      odataUser: s.odataUser,
      odataPassword: '',
      organizationCode: s.organizationCode,
      autoApply: s.autoApply,
      militaryPolicy: s.militaryPolicy,
      importDismissed: s.importDismissed,
      pushAllowedIps: s.pushAllowedIps,
    };
  });

  protected readonly f = form(this.model, (p) => {
    const odata = () => this.model().mode === 'ODATA';
    required(p.odataUrl, { message: 'Вкажіть адресу публікації 1С', when: odata });
    pattern(p.odataUrl, /^https?:\/\/[^\s/]+(\/\S*)?$/i, {
      message: 'Адреса — https://сервер/база',
    });
    required(p.odataUser, { message: 'Вкажіть користувача 1С', when: odata });
    required(p.odataPassword, {
      message: 'Вкажіть пароль',
      when: () => odata() && !this.data().settings.hasOdataPassword,
    });
    pattern(p.organizationCode, /^(\d{8}|\d{10})?$/, {
      message: 'Код ЄДРПОУ — 8 цифр (або 10 для ФОП)',
    });
    // HR sees the connection but does not change it
    const locked = () => !this.canConfigure();
    for (const field of [
      p.odataUrl,
      p.odataUser,
      p.odataPassword,
      p.organizationCode,
      p.pushAllowedIps,
    ])
      readonly(field, locked);
    for (const field of [p.autoApply, p.importDismissed]) disabled(field, locked);
  });

  /** «Запросити повторне отримання»: the reason is required. */
  protected readonly requestModel = signal({ reason: '' });
  protected readonly requestForm = form(this.requestModel, (p) => {
    required(p.reason, { message: 'Вкажіть причину повторного отримання' });
    pattern(p.reason, /\S/, { message: 'Вкажіть причину повторного отримання' });
    maxLength(p.reason, HR_FETCH_TEXT_MAX, {
      message: `Не більше ${HR_FETCH_TEXT_MAX} символів`,
    });
  });
  /** The director confirms his own repeat fetch in this dialog. */
  protected readonly confirmSelf = signal(false);
  /** The request the director is deciding in the dialog, with an optional comment. */
  protected readonly decision = signal<HrFetchDecision | null>(null);
  protected readonly decisionModel = signal({ comment: '' });
  protected readonly decisionForm = form(this.decisionModel, (p) => {
    maxLength(p.comment, HR_FETCH_TEXT_MAX, {
      message: `Не більше ${HR_FETCH_TEXT_MAX} символів`,
    });
  });
  /** The table of the requests is being reloaded after a request or a decision. */
  protected readonly requestsLoading = signal(false);

  /** How long the next key works (days; 0 — until revoked). */
  protected readonly tokenDays = signal('365');
  protected readonly tokenDaysOptions = HR_TOKEN_DAYS_OPTIONS.map((o) => ({ ...o }));

  /** The key just issued — shown once on this page and never again. */
  protected readonly issuedToken = signal('');
  /** Where 1C sends the data: the address of this application + the path of the API. */
  protected readonly pushUrl = signal('');
  protected readonly checkResult = signal<HrODataCheck | null>(null);
  protected readonly busy = signal<
    | ''
    | 'check'
    | 'pull'
    | 'token'
    | 'revoke'
    | 'remove'
    | 'apply'
    | 'discard'
    | 'request'
    | 'decide'
  >('');
  protected readonly confirmRevoke = signal(false);
  protected readonly confirmRemove = signal(false);

  protected readonly batch = signal<HrBatchView | null>(null);
  protected readonly actionFilter = signal<HrItemAction | ''>('');
  protected readonly batchItems = computed(() => {
    const b = this.batch();
    if (!b) return [];
    const filter = this.actionFilter();
    const rank = (i: HrBatchItem) => HR_ACTION_ORDER.indexOf(i.action);
    return b.items.filter((i) => !filter || i.action === filter).sort((a, c) => rank(a) - rank(c));
  });
  protected readonly batchActions = computed(() => {
    const b = this.batch();
    if (!b) return [];
    return HR_ACTION_ORDER.map((action) => ({
      action,
      count: b.items.filter((i) => i.action === action).length,
    })).filter((a) => a.count > 0);
  });

  constructor() {
    afterNextRender(() => {
      this.pushUrl.set(new URL(this.data().settings.pushUrl, document.baseURI).href);
    });
  }

  protected setMode(mode: HrSyncMode) {
    if (this.canConfigure()) this.model.update((m) => ({ ...m, mode }));
  }
  protected setSystem(value: string) {
    if (value) this.model.update((m) => ({ ...m, system: value as HrSystem }));
  }
  protected setPolicy(value: string) {
    if (value) this.model.update((m) => ({ ...m, militaryPolicy: value as HrMilitaryPolicy }));
  }

  protected async save(event: Event) {
    event.preventDefault();
    await submit(this.f, async () => {
      try {
        const m = this.model();
        await this.service.save(this.data().entityId, {
          ...m,
          odataUrl: m.odataUrl.trim(),
          odataUser: m.odataUser.trim(),
          organizationCode: m.organizationCode.trim(),
          pushAllowedIps: m.pushAllowedIps.trim(),
        });
        this.toast.success(
          m.mode === 'PUSH' && !this.data().settings.tokenPrefix
            ? 'Збережено — тепер видайте ключ для 1С'
            : m.mode === 'ODATA'
              ? 'Збережено — перевірте з’єднання'
              : 'Збережено',
        );
        this.checkResult.set(null);
        await this.refresh();
        return undefined;
      } catch (err) {
        return formSubmitErrors(err, this.f, this.notifyError);
      }
    });
  }

  /** The row menu of a request: the director (the main administrator) approves or rejects. */
  protected requestActions(request: HrFetchRequestView): MenuAction[] {
    return [
      {
        label: 'Погодити',
        icon: 'check',
        hint: 'Одне отримання протягом 7 днів',
        run: () => this.openDecision(request, 'approve'),
      },
      {
        label: 'Відхилити',
        icon: 'x',
        danger: true,
        run: () => this.openDecision(request, 'reject'),
      },
    ];
  }

  protected openDecision(request: HrFetchRequestView, action: HrFetchDecision['action']) {
    this.decisionModel.set({ comment: '' });
    this.decision.set({ request, action });
  }

  /** «Запросити повторне отримання»; the director first confirms in the dialog (see confirmOwn). */
  protected async request(event: Event) {
    event.preventDefault();
    await submit(this.requestForm, async () => {
      if (this.isDirector()) {
        this.confirmSelf.set(true);
        return undefined;
      }
      return this.sendRequest(false);
    });
  }

  /** The director confirmed: the request is recorded as approved by him, and the data are read at once (OData). */
  protected async confirmOwn() {
    const failed = await this.sendRequest(true);
    this.confirmSelf.set(false);
    if (!failed && this.data().settings.mode === 'ODATA') await this.pull(true);
  }

  private async sendRequest(confirmed: boolean) {
    this.busy.set('request');
    try {
      const reason = this.requestModel().reason.trim();
      const created = await this.service.requestFetch(
        this.data().entityId,
        confirmed ? { reason, confirmed } : { reason },
      );
      this.requestModel.set({ reason: '' });
      this.requestForm().reset();
      this.toast.success(
        created.status === 'APPROVED'
          ? 'Повторне отримання погоджено вами — діє 7 днів, одне отримання'
          : 'Запит надіслано директору — отримаєте дані після його погодження',
      );
      await this.reloadRequests();
      return undefined;
    } catch (err) {
      return formSubmitErrors(err, this.requestForm, this.notifyError);
    } finally {
      this.busy.set('');
    }
  }

  protected async decide() {
    const d = this.decision();
    if (!d) return;
    await submit(this.decisionForm, async () => {
      this.busy.set('decide');
      try {
        await this.service.decideFetch(
          this.data().entityId,
          d.request.id,
          d.action,
          this.decisionModel().comment.trim(),
        );
        this.decision.set(null);
        this.toast.success(
          d.action === 'approve'
            ? 'Погоджено: одне отримання протягом 7 днів'
            : 'Запит відхилено — дані з 1С не отримуватимуться',
        );
        await this.reloadRequests();
        return undefined;
      } catch (err) {
        return formSubmitErrors(err, this.decisionForm, this.notifyError);
      } finally {
        this.busy.set('');
      }
    });
  }

  private async reloadRequests() {
    this.requestsLoading.set(true);
    try {
      await this.refresh();
    } finally {
      this.requestsLoading.set(false);
    }
  }

  protected async issueToken() {
    this.busy.set('token');
    try {
      const { token } = await this.service.issueToken(
        this.data().entityId,
        Number(this.tokenDays()),
      );
      this.issuedToken.set(token);
      this.toast.success('Ключ видано — скопіюйте його в обробку 1С');
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося видати ключ'));
    } finally {
      this.busy.set('');
    }
  }

  protected async revokeToken() {
    if (!this.confirmRevoke()) {
      this.confirmRevoke.set(true);
      return;
    }
    this.busy.set('revoke');
    try {
      await this.service.revokeToken(this.data().entityId);
      this.issuedToken.set('');
      this.confirmRevoke.set(false);
      this.toast.success('Ключ відкликано — 1С більше не зможе надсилати дані');
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося відкликати ключ'));
    } finally {
      this.busy.set('');
    }
  }

  protected async copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast.success(`${what} скопійовано`);
    } catch {
      this.toast.error('Не вдалося скопіювати — виділіть і скопіюйте вручну');
    }
  }

  protected async check() {
    this.busy.set('check');
    try {
      const result = await this.service.check(this.data().entityId);
      this.checkResult.set(result);
      if (result.ok) this.toast.success(result.message);
      else this.toast.error(result.message);
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося перевірити з’єднання'));
    } finally {
      this.busy.set('');
    }
  }

  /** «Отримати»: asks first — the fetch is the only one (or spends the approval of the director). */
  protected async pull(confirmed = false) {
    const approved = this.fetchState() === 'APPROVED';
    if (
      !confirmed &&
      !(await this.confirm.confirm({
        title: approved ? 'Отримати дані з 1С за погодженням?' : 'Отримати дані з 1С?',
        text: approved
          ? 'Погодження директора дозволяє одне отримання — після нього знову знадобиться новий запит.'
          : 'Це єдине отримання без погодження. Після нього дані з 1С можна буде взяти повторно лише з погодження директора.',
        confirmLabel: 'Отримати дані',
        icon: 'alert',
        tone: 'warning',
      }))
    )
      return;
    this.busy.set('pull');
    try {
      const batch = await this.service.pull(this.data().entityId);
      this.toast.success(batch.message || 'Дані з 1С отримано');
      this.batch.set(batch);
      this.actionFilter.set('');
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося отримати дані з 1С'));
      // somebody has just used the fetch (or the approval expired): show the lock as it is now
      if (hrFetchLocked(err)) await this.refresh();
    } finally {
      this.busy.set('');
    }
  }

  protected async open(batchId: string) {
    if (this.batch()?.id === batchId) {
      this.batch.set(null);
      return;
    }
    try {
      this.batch.set(await this.service.batch(this.data().entityId, batchId));
      this.actionFilter.set('');
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося відкрити отримання'));
    }
  }

  protected async apply() {
    const b = this.batch();
    if (!b) return;
    this.busy.set('apply');
    try {
      const result = await this.service.apply(this.data().entityId, b.id);
      this.batch.set(result);
      if (result.status === 'APPLIED') this.toast.success(result.message);
      else this.toast.error(result.message);
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося застосувати'));
    } finally {
      this.busy.set('');
    }
  }

  protected async discard() {
    const b = this.batch();
    if (!b) return;
    this.busy.set('discard');
    try {
      this.batch.set(await this.service.discard(this.data().entityId, b.id));
      this.toast.success('Отримання відхилено — картки не змінено');
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося відхилити'));
    } finally {
      this.busy.set('');
    }
  }

  protected async remove() {
    if (!this.confirmRemove()) {
      this.confirmRemove.set(true);
      return;
    }
    this.busy.set('remove');
    try {
      await this.service.remove(this.data().entityId);
      this.issuedToken.set('');
      this.batch.set(null);
      this.confirmRemove.set(false);
      this.toast.success(
        this.done()
          ? 'Інтеграцію вимкнено, ключ і історію видалено. Повторне отримання — як і раніше, лише з погодження директора'
          : 'Інтеграцію вимкнено, ключ і історію видалено',
      );
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err, 'Не вдалося вимкнути'));
    } finally {
      this.busy.set('');
    }
  }
}
