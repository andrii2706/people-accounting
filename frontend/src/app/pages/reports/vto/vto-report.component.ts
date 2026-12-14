import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import {
  type MenuAction,
  UiButtonComponent,
  UiDateInputComponent,
  UiEmptyStateComponent,
  UiIconComponent,
  UiMenuComponent,
  UiPageHeaderComponent,
  UiSkeletonListComponent,
} from '@mr/ui';
import { DeliveryLineComponent } from '../../../shared/components/delivery-line/delivery-line.component';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import { LetterStatusBadgeComponent } from '../../../shared/components/letter-status-badge/letter-status-badge.component';
import type { Letter } from '../../../shared/interfaces/letter.interface';
import type { VtoReportData } from '../../../shared/interfaces/vto.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { AuthService } from '../../../shared/services/auth.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { LettersService } from '../../../shared/services/letters.service';
import { NavigationStateService } from '../../../shared/services/navigation-state.service';
import { VtoService } from '../../../shared/services/vto.service';
import { todayIso } from '../../../shared/utils/date.utils';
import { splitTck } from '../../../shared/utils/lists-view.utils';
import { injectQueryParamsUpdate } from '../../../shared/utils/router.utils';
import { deadlineText, formatThousands } from '../../../shared/utils/vto.utils';
import { VtoLetterDialogComponent } from './vto-letter-dialog.component';

/** A registered statement with the actions of its «⋯» menu. */
interface StatementRow {
  letter: Letter;
  actions: MenuAction[];
}

/** «Відомість ВТО» (Звітність): the statement on a date, the deadline, and the statements already registered. */
@Component({
  selector: 'app-vto-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiPageHeaderComponent,
    UiButtonComponent,
    UiDateInputComponent,
    UiEmptyStateComponent,
    UiIconComponent,
    UiMenuComponent,
    UiSkeletonListComponent,
    LegalEntityFilterComponent,
    LetterStatusBadgeComponent,
    DeliveryLineComponent,
    VtoLetterDialogComponent,
    UaDatePipe,
  ],
  templateUrl: './vto-report.component.html',
})
export class VtoReportComponent {
  private readonly lettersService = inject(LettersService);
  private readonly vto = inject(VtoService);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly files = inject(FileDownloadService);
  protected readonly auth = inject(AuthService);
  protected readonly isLoading = inject(NavigationStateService).isNavigating;
  protected readonly formatThousands = formatThousands;
  protected readonly splitTck = splitTck;
  private readonly today = todayIso();

  /** From vtoReportResolver (?date=, ?entity=). */
  readonly report = input.required<VtoReportData>();
  protected readonly entityId = computed(() => this.report().entityId);
  protected readonly date = computed(() => this.report().date);
  protected readonly preview = computed(() => this.report().preview);
  protected readonly snapshot = computed(() => this.preview()?.snapshot ?? null);
  protected readonly banner = computed(() => {
    const d = this.report().deadline;
    return d ? deadlineText(d) : null;
  });
  protected readonly sent = computed(() => this.report().deadline?.sent ?? false);

  /** Without a TCK the letter has nobody to go to: it is shown as an error and registering is closed. */
  protected readonly noTck = computed(
    () => this.preview()?.warnings.some((w) => w.code === 'NO_TCK') ?? false,
  );
  protected readonly noTckMessage = computed(
    () => this.preview()?.warnings.find((w) => w.code === 'NO_TCK')?.message ?? '',
  );
  protected readonly warnings = computed(
    () => this.preview()?.warnings.filter((w) => w.code !== 'NO_TCK') ?? [],
  );
  /** The query the other VTO pages are opened with: the chosen legal entity stays. */
  protected readonly entityQuery = computed(() => {
    const id = this.entityId();
    return id ? { entity: id } : {};
  });
  protected readonly downloadUrl = computed(() => {
    const id = this.entityId();
    return id ? this.vto.statementDocxUrl(id, this.date()) : '';
  });
  protected readonly dialogOpen = signal(false);

  /** The registered statements of the legal entity; no request without one. */
  protected readonly statements = rxResource({
    params: () => this.entityId() || undefined,
    stream: ({ params: id }) =>
      this.lettersService
        .list({ type: 'VTO_STATEMENT' })
        .pipe(map((letters) => letters.filter((l) => l.legalEntityId === id))),
  });
  protected readonly rows = computed<StatementRow[]>(() =>
    (this.statements.value() ?? []).map((letter) => ({ letter, actions: this.actionsOf(letter) })),
  );

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected setDate(date: string) {
    // the field reports every keystroke — react only to a complete date or clearing
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    void this.updateQuery({ date: date && date !== this.today ? date : '' });
  }

  /** The «⋯» menu of a statement: the same documents the letter page offers. */
  private actionsOf(l: Letter): MenuAction[] {
    const docx = this.lettersService.documentUrl(l.id);
    const inventory = this.lettersService.inventoryUrl(l.id);
    const post = this.lettersService.postPackageUrl(l.id);
    const actions: MenuAction[] = [
      { label: 'Відкрити лист', icon: 'fileText', link: ['/letters', l.id] },
      {
        label: 'Документ .docx',
        icon: 'download',
        hint: 'Супровідний лист і відомість',
        disabled: this.files.busy() === docx,
        run: () => this.files.download(docx, 'lyst.docx'),
      },
      {
        label: 'Опис вкладення ф.107',
        icon: 'download',
        disabled: !l.tckId || this.files.busy() === inventory,
        run: () => this.files.download(inventory, 'opys-f107.docx'),
      },
      {
        label: 'Для пошти .zip',
        icon: 'download',
        hint: 'Лист, ф.107 і наклейка',
        disabled: !l.tckId || this.files.busy() === post,
        run: () => this.files.download(post, 'dlya-poshty.zip'),
      },
    ];
    if (this.auth.canEdit() && l.status === 'DRAFT') {
      actions.push({
        label: 'Позначити надісланим',
        icon: 'mail',
        hint: 'Спосіб і дата передачі — на сторінці листа',
        link: ['/letters', l.id],
      });
    }
    return actions;
  }
}
