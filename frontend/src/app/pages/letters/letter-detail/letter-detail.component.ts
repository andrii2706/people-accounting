import { AuthService } from '../../../shared/services/auth.service';
import { tckOption } from '../../../shared/utils/tck.utils';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LetterStatusBadgeComponent } from '../../../shared/components/letter-status-badge/letter-status-badge.component';
import { LETTER_TYPE_LABELS } from '../../../shared/constants/letter.constants';
import type { LetterDetails } from '../../../shared/interfaces/letter.interface';
import type { SigningConfig, SigningState } from '../../../shared/interfaces/signature.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { LettersService } from '../../../shared/services/letters.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import { LetterSigningComponent } from '../letter-signing/letter-signing.component';
import { LetterDeliveryComponent } from '../letter-delivery/letter-delivery.component';
import type { SelectOption } from '../../../shared/interfaces/ui.interface';
import {
  UiButtonComponent,
  UiButtonLinkDirective,
  UiConfirmService,
  UiDateInputComponent,
  UiIconComponent,
  UiSelectComponent,
  UiToastService,
} from '@mr/ui';

@Component({
  selector: 'app-letter-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiDateInputComponent,
    UiSelectComponent,
    RouterLink,
    UiIconComponent,
    LetterStatusBadgeComponent,
    UaDatePipe,
    LetterSigningComponent,
    LetterDeliveryComponent,
    UiButtonComponent,
    UiButtonLinkDirective,
  ],
  templateUrl: './letter-detail.component.html',
})
export class LetterDetailComponent {
  private readonly dialogs = inject(UiConfirmService);
  protected readonly auth = inject(AuthService);
  protected readonly lettersService = inject(LettersService);
  protected readonly files = inject(FileDownloadService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);
  protected readonly dict = inject(DictionariesService);

  readonly id = input.required<string>();

  /** Letter from letterDetailsResolver; after changes the resolver is re-run. */
  readonly letter = input.required<LetterDetails>();
  /** E-signing state (letterSigningResolver) and widget settings (signingConfigResolver). */
  readonly signing = input.required<SigningState>();
  readonly signingConfig = input.required<SigningConfig>();
  protected readonly signed = computed(() => this.signing().signatures.length > 0);
  protected readonly l = computed(() => this.letter());
  private readonly refresh = injectRouteRefresh();
  protected readonly typeLabel = computed(() =>
    this.l() ? LETTER_TYPE_LABELS[this.l()!.type] : '',
  );

  protected readonly number = linkedSignal(() => this.l()?.number ?? '');
  protected readonly date = linkedSignal(() => this.l()?.date ?? '');

  protected async saveMeta() {
    await this.mutate(
      () => this.lettersService.update(this.id(), { number: this.number(), date: this.date() }),
      'Реквізити збережено',
    );
  }

  protected readonly tckOptions = computed<SelectOption[]>(() =>
    this.dict.activeTcks().map(tckOption),
  );

  protected async changeTck(tckId: string) {
    await this.mutate(() => this.lettersService.update(this.id(), { tckId }), 'Адресата змінено');
  }

  protected refreshPage() {
    void this.refresh();
  }

  protected async remove() {
    const ok = await this.dialogs.confirm({
      title: 'Видалити чернетку листа?',
      text: 'Повідомлення з неї повернуться в чергу ТЦК.',
      confirmLabel: 'Видалити чернетку',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await this.lettersService.remove(this.id());
      this.toast.success('Чернетку видалено');
      await this.router.navigate(['/letters']);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    }
  }

  /** The notice a copy is being made of (its button is busy). */
  protected readonly copying = signal<string | null>(null);

  /** «Створити таке саме»: a new draft with this notice for the same employee — it opens at once. */
  protected async copyNotice(noticeId: string) {
    if (this.copying()) return;
    this.copying.set(noticeId);
    try {
      const letter = await this.lettersService.copyNotice(noticeId);
      this.toast.success('Створено чернетку з таким самим повідомленням');
      await this.router.navigate(['/letters', letter.id]);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.copying.set(null);
    }
  }

  private readonly saving = signal(false);
  private async mutate(action: () => Promise<unknown>, success: string) {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      await action();
      this.toast.success(success);
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
      await this.refresh();
    } finally {
      this.saving.set(false);
    }
  }
}
