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
import { form, FormField, maxLength, required, submit } from '@angular/forms/signals';
import { Router } from '@angular/router';
import {
  UiButtonComponent,
  UiDateInputComponent,
  UiFormFieldComponent,
  UiModalComponent,
  UiToastService,
} from '@mr/ui';
import type { VtoPreview } from '../../../shared/interfaces/vto.interface';
import { VtoService } from '../../../shared/services/vto.service';
import { formSubmitErrors } from '../../../shared/utils/api-error.utils';
import { isoToDisplay, todayIso } from '../../../shared/utils/date.utils';

/** The fields of the dialog as typed. */
interface LetterForm {
  date: string;
  number: string;
}

/**
 * «Зареєструвати лист з відомістю ВТО»: the statement on `reportDate` is frozen into a letter to the TCK; the
 * outgoing number is the next one in the register unless typed. Opens the letter when it is created.
 */
@Component({
  selector: 'app-vto-letter-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiModalComponent,
    FormField,
    UiFormFieldComponent,
    UiDateInputComponent,
    UiButtonComponent,
  ],
  templateUrl: './vto-letter-dialog.component.html',
})
export class VtoLetterDialogComponent {
  private readonly vto = inject(VtoService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);

  readonly entityId = input.required<string>();
  readonly reportDate = input.required<string>();
  readonly preview = input.required<VtoPreview>();
  readonly open = input(false);
  readonly closed = output<void>();

  protected readonly display = isoToDisplay;
  protected readonly snapshot = computed(() => this.preview().snapshot);
  /** The warnings that do not block: the letter can be registered with them. */
  protected readonly warnings = computed(() =>
    this.preview().warnings.filter((w) => w.code !== 'NO_TCK'),
  );

  protected readonly model = signal<LetterForm>({ date: todayIso(), number: '' });
  protected readonly form = form(this.model, (p) => {
    required(p.date, { message: 'Вкажіть дату листа' });
    maxLength(p.number, 50, { message: 'Не довше 50 символів' });
  });
  protected readonly saving = signal(false);

  constructor() {
    // every opening starts from today and the automatic number
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.model.set({ date: todayIso(), number: '' });
        this.form().reset();
      });
    });
  }

  protected async register(event: Event) {
    event.preventDefault();
    await submit(this.form, async () => {
      const { date, number } = this.model();
      this.saving.set(true);
      try {
        const letter = await this.vto.createLetter({
          legalEntityId: this.entityId(),
          reportDate: this.reportDate(),
          date,
          number: number.trim() || undefined,
        });
        this.toast.success(`Зареєстровано вих. № ${letter.number}`);
        this.closed.emit();
        await this.router.navigate(['/letters', letter.id]);
        return undefined;
      } catch (err) {
        return formSubmitErrors(err, this.form, (message) => this.toast.error(message));
      } finally {
        this.saving.set(false);
      }
    });
  }
}
