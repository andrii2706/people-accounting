import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  applyEach,
  form,
  FormField,
  maxLength,
  pattern,
  required,
  submit,
} from '@angular/forms/signals';
import {
  type SelectOption,
  UiButtonComponent,
  UiEmptyStateComponent,
  UiFormFieldComponent,
  UiPageHeaderComponent,
  UiPhoneInputComponent,
  UiSelectComponent,
  UiSkeletonListComponent,
  UiToastService,
} from '@mr/ui';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import {
  VTO_CONTACT_ROLES,
  VTO_INDUSTRY_MAX_LENGTH,
  VTO_OWNERSHIP_FORMS,
} from '../../../shared/constants/vto.constants';
import type { VtoRequisitesForm } from '../../../shared/interfaces/vto.interface';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { AuthService } from '../../../shared/services/auth.service';
import { VtoService } from '../../../shared/services/vto.service';
import { formSubmitErrors } from '../../../shared/utils/api-error.utils';
import { injectQueryParamsUpdate } from '../../../shared/utils/router.utils';
import { tckOption } from '../../../shared/utils/tck.utils';
import { requisitesToInput, settingsToRequisitesForm } from '../../../shared/utils/vto.utils';
import { MESSAGE, PATTERN } from '../../../shared/validators/employee-rules';
import type { VtoEntity } from '../resolvers/vto.resolvers';

const EMPTY_FORM: VtoRequisitesForm = {
  tckId: '',
  ownership: '',
  industry: '',
  garageLocation: '',
  alertPhone: '',
  contacts: [],
};

/** «Реквізити відомості»: the addressee TCK, ownership form, garage, alert phone and the heads of section 4. */
@Component({
  selector: 'app-vto-requisites',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormField,
    UiPageHeaderComponent,
    UiButtonComponent,
    UiEmptyStateComponent,
    UiFormFieldComponent,
    UiPhoneInputComponent,
    UiSelectComponent,
    UiSkeletonListComponent,
    LegalEntityFilterComponent,
  ],
  templateUrl: './requisites.component.html',
})
export class RequisitesComponent {
  private readonly vto = inject(VtoService);
  private readonly toast = inject(UiToastService);
  private readonly dict = inject(DictionariesService);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly auth = inject(AuthService);

  /** From vtoEntityResolver; entityId is null while a main administrator has not chosen a legal entity. */
  readonly entity = input.required<VtoEntity>();
  protected readonly entityId = computed(() => this.entity().entityId);

  /** No request without a legal entity. */
  protected readonly data = rxResource({
    params: () => this.entityId() || undefined,
    stream: ({ params: id }) => this.vto.settings(id),
  });

  protected readonly model = signal<VtoRequisitesForm>(EMPTY_FORM);
  protected readonly form = form(this.model, (p) => {
    required(p.tckId, { message: 'Оберіть ТЦК, якому подається відомість' });
    required(p.ownership, { message: 'Оберіть форму власності' });
    maxLength(p.industry, VTO_INDUSTRY_MAX_LENGTH, {
      message: MESSAGE.tooLong(VTO_INDUSTRY_MAX_LENGTH),
    });
    maxLength(p.garageLocation, 500, { message: MESSAGE.tooLong(500) });
    pattern(p.alertPhone, PATTERN.phoneE164, { message: MESSAGE.phoneE164 });
    applyEach(p.contacts, (c) => {
      maxLength(c.position, 300, { message: MESSAGE.tooLong(300) });
      maxLength(c.fullName, 300, { message: MESSAGE.tooLong(300) });
      maxLength(c.address, 500, { message: MESSAGE.tooLong(500) });
      pattern(c.officePhone, PATTERN.phoneE164, { message: MESSAGE.phoneE164 });
      pattern(c.mobilePhone, PATTERN.phoneE164, { message: MESSAGE.phoneE164 });
    });
  });
  protected readonly saving = signal(false);
  protected readonly roleLabels = VTO_CONTACT_ROLES;
  protected readonly ownershipOptions: SelectOption[] = VTO_OWNERSHIP_FORMS;

  /** Active TCKs; the one already chosen stays selectable even if it was deactivated. */
  protected readonly tckOptions = computed<SelectOption[]>(() => {
    const options = this.dict.activeTcks().map(tckOption);
    const chosen = this.data.value()?.tckId;
    const missing = chosen && !options.some((o) => o.value === chosen);
    const current = missing ? this.dict.tcks().find((t) => t.id === chosen) : undefined;
    return current ? [tckOption(current), ...options] : options;
  });

  /**
   * «Підставлено автоматично»: the server filled the value in (nothing chosen yet) and the form still shows it — gone
   * once the user picks another one or saves the page.
   */
  protected readonly tckDefaulted = computed(() => {
    const loaded = this.data.value();
    return !!loaded?.defaults.tck && this.model().tckId === (loaded.tckId ?? '');
  });
  protected readonly headDefaulted = computed(() => !!this.data.value()?.defaults.headContact);

  constructor() {
    // the form starts from what the server returned (defaults when nothing is saved yet)
    effect(() => {
      const settings = this.data.value();
      if (!settings) return;
      untracked(() => {
        this.model.set(settingsToRequisitesForm(settings));
        this.form().reset();
      });
    });
  }

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected async save(event: Event) {
    event.preventDefault();
    const id = this.entityId();
    // nothing to save before the settings are loaded
    if (!id || !this.data.hasValue()) return;
    await submit(this.form, async () => {
      this.saving.set(true);
      try {
        await this.vto.saveSettings(id, requisitesToInput(this.model()));
        this.toast.success('Реквізити збережено');
        this.data.reload();
        return undefined;
      } catch (err) {
        return formSubmitErrors(err, this.form, (message) => this.toast.error(message));
      } finally {
        this.saving.set(false);
      }
    });
  }
}
