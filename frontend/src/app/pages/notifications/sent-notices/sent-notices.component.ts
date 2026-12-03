import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  UiButtonComponent,
  UiIconComponent,
  UiMenuComponent,
  UiSegmentedComponent,
  UiTableComponent,
  UiToastService,
} from '@mr/ui';
import { AuthService } from '../../../shared/services/auth.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { DeliveryLineComponent } from '../../../shared/components/delivery-line/delivery-line.component';
import { LetterStatusBadgeComponent } from '../../../shared/components/letter-status-badge/letter-status-badge.component';
import {
  NOTICE_SEARCH_DELAY_MS,
  NOTICE_STATE_OPTIONS,
} from '../../../shared/constants/letter.constants';
import { SENT_NOTICE_HEADERS } from '../../../shared/constants/letters-table.constants';
import type {
  EmployeeNotice,
  NoticeRegistryPage,
} from '../../../shared/interfaces/letter.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { LettersService } from '../../../shared/services/letters.service';

/**
 * «Сформовані й надіслані» on the page «Повідомлення ТЦК»: every notice already formed — who, what changed, the
 * letter it went in, whether it was handed over and whether the TCK confirmed it — with the text (.docx).
 */
@Component({
  selector: 'app-sent-notices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiButtonComponent,
    UiIconComponent,
    UiMenuComponent,
    UiSegmentedComponent,
    UiTableComponent,
    DeliveryLineComponent,
    LetterStatusBadgeComponent,
    UaDatePipe,
  ],
  templateUrl: './sent-notices.component.html',
})
export class SentNoticesComponent {
  protected readonly lettersService = inject(LettersService);
  protected readonly auth = inject(AuthService);
  private readonly files = inject(FileDownloadService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);
  /** The notice a copy is being made of (its button is busy). */
  protected readonly copying = signal<string | null>(null);

  protected readonly headers = SENT_NOTICE_HEADERS;
  protected readonly states = NOTICE_STATE_OPTIONS;
  /** What is typed in the search box (applied after a short pause). */
  protected readonly typed = signal('');
  private readonly q = signal('');
  protected readonly state = signal('');
  protected readonly page = signal(1);

  protected readonly result = httpResource<NoticeRegistryPage>(() =>
    this.lettersService.noticeRegistryUrl({ q: this.q(), state: this.state(), page: this.page() }),
  );
  protected readonly items = computed(() => this.result.value()?.items ?? []);
  protected readonly total = computed(() => this.result.value()?.total ?? 0);
  /** «1–50 з 123». */
  protected readonly range = computed(() => {
    const r = this.result.value();
    if (!r?.total) return '';
    const from = (r.page - 1) * r.pageSize + 1;
    return `${from}–${Math.min(r.total, from + r.items.length - 1)} з ${r.total}`;
  });
  protected readonly hasPrev = computed(() => this.page() > 1);
  protected readonly hasNext = computed(() => {
    const r = this.result.value();
    return !!r && r.page * r.pageSize < r.total;
  });
  protected readonly filtered = computed(() => !!this.q() || !!this.state());

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected search(value: string) {
    this.typed.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.q.set(value.trim());
      this.page.set(1);
    }, NOTICE_SEARCH_DELAY_MS);
  }

  protected setState(value: string) {
    this.state.set(value);
    this.page.set(1);
  }

  protected go(delta: number) {
    this.page.update((p) => Math.max(1, p + delta));
  }

  /** The «⋯» menu of a row: a new draft with the same notice (editors) and the notice text (.docx). */
  protected noticeActions(n: EmployeeNotice): MenuAction[] {
    const actions: MenuAction[] = [];
    if (n.employeeId && this.auth.canEdit()) {
      const copying = this.copying();
      actions.push({
        label: 'Створити таке саме',
        icon: 'copy',
        hint: copying === n.id ? 'Створюється…' : 'Нова чернетка з таким самим повідомленням',
        disabled: !!copying,
        run: () => this.copy(n.id),
      });
    }
    if (!n.letter.external) {
      const url = this.lettersService.noticeDocxUrl(n.id);
      actions.push({
        label: 'Текст повідомлення .docx',
        icon: 'fileText',
        hint: this.files.busy() === url ? 'Завантажується…' : 'Додаток 4 до Порядку',
        disabled: this.files.busy() === url,
        run: () => this.files.download(url, 'povidomlennia.docx'),
      });
    }
    return actions;
  }

  /** «Створити таке саме»: a new draft with this notice for the same employee — it opens at once. */
  protected async copy(noticeId: string) {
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
}
