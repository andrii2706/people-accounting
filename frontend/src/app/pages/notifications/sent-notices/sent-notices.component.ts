import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiButtonComponent, UiIconComponent, UiSegmentedComponent, UiTableComponent } from '@mr/ui';
import { DeliveryLineComponent } from '../../../shared/components/delivery-line/delivery-line.component';
import { LetterStatusBadgeComponent } from '../../../shared/components/letter-status-badge/letter-status-badge.component';
import {
  NOTICE_SEARCH_DELAY_MS,
  NOTICE_STATE_OPTIONS,
} from '../../../shared/constants/letter.constants';
import type { NoticeRegistryPage } from '../../../shared/interfaces/letter.interface';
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
}
