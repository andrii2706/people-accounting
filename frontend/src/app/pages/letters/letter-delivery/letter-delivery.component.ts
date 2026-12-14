import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import {
  UiButtonComponent,
  UiConfirmService,
  UiDateInputComponent,
  UiIconButtonComponent,
  UiIconComponent,
  UiSelectComponent,
  UiToastService,
} from '@mr/ui';
import {
  EMPTY_DELIVERY_FORM,
  PROOF_ACCEPT,
  PROOF_MAX_MB,
  PROOFS_PER_LETTER,
  SENT_METHOD_OPTIONS,
  SENT_METHODS,
  UKRPOSHTA_TRACKING_URL,
} from '../../../shared/constants/letter.constants';
import type {
  DeliveryForm,
  LetterDetails,
  LetterProof,
  SentMethod,
} from '../../../shared/interfaces/letter.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { UaDateTimePipe } from '../../../shared/pipes/ua-date-time.pipe';
import { AuthService } from '../../../shared/services/auth.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { LettersService } from '../../../shared/services/letters.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { todayIso } from '../../../shared/utils/date.utils';
import {
  deliveryForm,
  deliveryUpdate,
  markSentRequest,
  receivedText,
} from '../../../shared/utils/letter.utils';
import { fileSize } from '../../../shared/utils/list-settings.utils';

/**
 * «Передача в ТЦК» of a letter: how it was handed over (Ukrposhta, by hand, EDMS, e-mail with a KEP), the
 * tracking number, the TCK incoming number and date, and the files that prove it.
 */
@Component({
  selector: 'app-letter-delivery',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiButtonComponent,
    UiDateInputComponent,
    UiIconButtonComponent,
    UiIconComponent,
    UiSelectComponent,
    UaDatePipe,
    UaDateTimePipe,
  ],
  templateUrl: './letter-delivery.component.html',
})
export class LetterDeliveryComponent {
  protected readonly auth = inject(AuthService);
  protected readonly lettersService = inject(LettersService);
  protected readonly files = inject(FileDownloadService);
  private readonly dialogs = inject(UiConfirmService);
  private readonly toast = inject(UiToastService);

  readonly letter = input.required<LetterDetails>();
  /** The letter changed on the server — the page reloads it. */
  readonly changed = output<void>();

  protected readonly methods = SENT_METHOD_OPTIONS;
  protected readonly accept = PROOF_ACCEPT;
  protected readonly maxMb = PROOF_MAX_MB;
  protected readonly maxFiles = PROOFS_PER_LETTER;
  protected readonly trackingUrl = UKRPOSHTA_TRACKING_URL;
  protected readonly today = todayIso();
  protected readonly size = fileSize;

  protected readonly sent = computed(() => this.letter().status === 'SENT');
  protected readonly received = computed(() => receivedText(this.letter()));
  /** What the letter was handed over by (the saved way). */
  protected readonly sentMeta = computed(() => {
    const m = this.letter().sentMethod;
    return m ? SENT_METHODS[m] : null;
  });

  /** The form: a new hand-over for a draft, the saved details for a letter already handed over. */
  protected readonly form = linkedSignal<DeliveryForm>(() =>
    this.sent() ? deliveryForm(this.letter()) : { ...EMPTY_DELIVERY_FORM, sentDate: todayIso() },
  );
  /** What the chosen way asks for and what proves it. */
  protected readonly meta = computed(() => {
    const m = this.form().method;
    return m ? SENT_METHODS[m] : null;
  });
  protected readonly editing = linkedSignal({ source: this.letter, computation: () => false });
  protected readonly methodError = signal('');
  protected readonly busy = signal(false);
  protected readonly uploading = signal(false);

  protected patch<K extends keyof DeliveryForm>(key: K, value: DeliveryForm[K]) {
    this.form.update((f) => ({ ...f, [key]: value }));
    if (key === 'method') this.methodError.set('');
  }

  protected setMethod(value: string) {
    this.patch('method', value as SentMethod | '');
  }

  protected async markSent() {
    const body = markSentRequest(this.form(), this.today);
    if (!body) {
      this.methodError.set('Оберіть, як передаєте лист');
      return;
    }
    const ok = await this.dialogs.confirm({
      title: 'Позначити лист переданим у ТЦК?',
      text: 'Після цього лист не можна буде редагувати. Підтвердження (скан, квитанцію) можна додати одразу або пізніше.',
      confirmLabel: 'Позначити переданим',
      icon: 'send',
    });
    if (!ok) return;
    await this.run(
      () => this.lettersService.markSent(this.letter().id, body),
      'Позначено як переданий у ТЦК',
    );
  }

  protected async saveDelivery() {
    const body = deliveryUpdate(this.form(), this.letter());
    if (!Object.keys(body).length) {
      this.editing.set(false);
      return;
    }
    await this.run(
      () => this.lettersService.updateDelivery(this.letter().id, body),
      'Дані передачі збережено',
    );
  }

  protected cancelEdit() {
    this.form.set(deliveryForm(this.letter()));
    this.editing.set(false);
  }

  protected async upload(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (!picked.length || this.uploading()) return;
    const room = PROOFS_PER_LETTER - this.letter().proofs.length;
    if (picked.length > room) {
      this.toast.error(`До листа можна додати не більше ${PROOFS_PER_LETTER} файлів`);
      return;
    }
    const tooBig = picked.find((f) => f.size > PROOF_MAX_MB * 1024 * 1024);
    if (tooBig) {
      this.toast.error(`«${tooBig.name}» більший за ${PROOF_MAX_MB} МБ`);
      return;
    }
    this.uploading.set(true);
    let added = 0;
    try {
      for (const file of picked) {
        await this.lettersService.addProof(this.letter().id, file);
        added++;
      }
      this.toast.success(added === 1 ? 'Підтвердження додано' : `Додано файлів: ${added}`);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.uploading.set(false);
      if (added) this.changed.emit();
    }
  }

  protected download(p: LetterProof) {
    void this.files.download(this.lettersService.proofUrl(this.letter().id, p.id), p.fileName);
  }

  protected proofBusy(p: LetterProof) {
    return this.files.busy() === this.lettersService.proofUrl(this.letter().id, p.id);
  }

  protected async removeProof(p: LetterProof) {
    const ok = await this.dialogs.confirm({
      title: `Прибрати «${p.fileName}»?`,
      text: 'Файл зникне зі сторінки листа. Журнал змін збереже, хто й коли його прибрав.',
      confirmLabel: 'Прибрати',
      tone: 'danger',
    });
    if (!ok) return;
    await this.run(
      () => this.lettersService.removeProof(this.letter().id, p.id),
      'Підтвердження прибрано',
    );
  }

  private async run(action: () => Promise<unknown>, success: string) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await action();
      this.toast.success(success);
      this.changed.emit();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
