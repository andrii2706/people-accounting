import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { form, FormField, maxLength, required, submit, validate } from '@angular/forms/signals';
import {
  UiAlertComponent,
  UiButtonComponent,
  UiCheckboxComponent,
  UiDateInputComponent,
  UiFormFieldComponent,
  UiIconComponent,
  UiModalComponent,
  UiToastService,
} from '@mr/ui';
import {
  RESTORE_BASIS_MAX,
  RESTORE_REASON_MAX,
} from '../../../../shared/constants/employee-version.constants';
import type {
  RestoreForm,
  VersionCard,
} from '../../../../shared/interfaces/employee-version.interface';
import { UaDatePipe } from '../../../../shared/pipes/ua-date.pipe';
import { EmployeeVersionsService } from '../../../../shared/services/employee-versions.service';
import { apiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { todayIso } from '../../../../shared/utils/date.utils';
import {
  differingRows,
  needsTckNotice,
  restorableRows,
  restorePayload,
} from '../../../../shared/utils/employee-version.utils';
import { MESSAGE } from '../../../../shared/validators/employee-rules';

const EMPTY: RestoreForm = { reason: '', effectiveDate: '', basis: '', notify: true };

/**
 * «Повернути попередні дані»: the fields of the version that differ from the card — all of them or only the
 * ticked ones — with a required reason. The card is saved as a new version (nothing is removed); for the data the
 * TCK is notified about, the date and the grounds are asked as on a save of the card.
 */
@Component({
  selector: 'app-restore-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiModalComponent,
    FormField,
    UiFormFieldComponent,
    UiDateInputComponent,
    UiCheckboxComponent,
    UiAlertComponent,
    UiIconComponent,
    UiButtonComponent,
    UaDatePipe,
  ],
  templateUrl: './restore-dialog.component.html',
})
export class RestoreDialogComponent {
  private readonly versions = inject(EmployeeVersionsService);
  private readonly toast = inject(UiToastService);

  /** The version to restore from, with its differences from the card now. */
  readonly card = input<VersionCard | null>(null);
  readonly open = input(false);
  readonly closed = output<void>();
  readonly restored = output<void>();

  protected readonly rows = computed(() => differingRows(this.card()));
  protected readonly restorable = computed(() => restorableRows(this.card()));
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly allSelected = computed(
    () => this.restorable().length > 0 && this.selected().size === this.restorable().length,
  );
  /** Restoring the surname, the passport, an address or the position queues a notice to the TCK. */
  protected readonly notice = computed(() => needsTckNotice(this.selected()));

  protected readonly model = signal<RestoreForm>({ ...EMPTY });
  protected readonly form = form(this.model, (p) => {
    required(p.reason, { message: 'Вкажіть причину повернення' });
    validate(p.reason, ({ value }) =>
      value() && !value().trim()
        ? { kind: 'blank', message: 'Вкажіть причину повернення' }
        : undefined,
    );
    maxLength(p.reason, RESTORE_REASON_MAX, { message: MESSAGE.tooLong(RESTORE_REASON_MAX) });
    validate(p.effectiveDate, ({ value }) =>
      value() && value() > todayIso() ? { kind: 'future', message: MESSAGE.futureDate } : undefined,
    );
    maxLength(p.basis, RESTORE_BASIS_MAX, { message: MESSAGE.tooLong(RESTORE_BASIS_MAX) });
  });
  protected readonly saving = signal(false);
  /** Why the server refused (a rule of the card, a taken RNOKPP…) — shown in the window, nothing is lost. */
  protected readonly error = signal('');

  constructor() {
    // every opening starts with everything ticked and an empty reason
    effect(() => {
      if (!this.open()) return;
      const rows = this.restorable();
      untracked(() => {
        this.selected.set(new Set(rows.map((r) => r.field)));
        this.model.set({ ...EMPTY, effectiveDate: todayIso() });
        this.form().reset();
        this.error.set('');
      });
    });
  }

  protected toggle(field: string, on: boolean) {
    this.selected.update((set) => {
      const next = new Set(set);
      if (on) next.add(field);
      else next.delete(field);
      return next;
    });
  }

  protected toggleAll(on: boolean) {
    this.selected.set(new Set(on ? this.restorable().map((r) => r.field) : []));
  }

  protected async save(event: Event) {
    event.preventDefault();
    const card = this.card();
    if (!card) return;
    this.error.set('');
    if (!this.selected().size) {
      this.error.set('Оберіть хоча б одне поле, яке треба повернути.');
      return;
    }
    await submit(this.form, async () => {
      // in the order of the card, not of the clicks
      const fields = this.restorable()
        .map((r) => r.field)
        .filter((f) => this.selected().has(f));
      this.saving.set(true);
      try {
        await this.versions.restore(
          card.employeeId,
          card.version.id,
          restorePayload(this.model(), fields),
        );
        this.toast.success(
          this.notice() && this.model().notify
            ? 'Дані повернуто · створено нову версію · повідомлення ТЦК додано до черги'
            : 'Дані повернуто · створено нову версію картки',
        );
        this.restored.emit();
      } catch (err) {
        this.error.set(apiErrorMessage(err, 'Не вдалося повернути дані. Спробуйте ще раз.'));
      } finally {
        this.saving.set(false);
      }
      return undefined;
    });
  }
}
