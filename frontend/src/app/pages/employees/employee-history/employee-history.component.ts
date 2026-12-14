import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  UiAlertComponent,
  UiBadgeComponent,
  UiButtonComponent,
  UiButtonLinkDirective,
  UiDateInputComponent,
  UiEmptyStateComponent,
  UiIconComponent,
  UiMenuComponent,
  UiSegmentedComponent,
  UiSkeletonListComponent,
} from '@mr/ui';
import {
  VERSION_SOURCE_TONES,
  VERSION_VIEW_MODES,
} from '../../../shared/constants/employee-version.constants';
import type {
  VersionCard,
  VersionSummary,
  VersionViewMode,
} from '../../../shared/interfaces/employee-version.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { UaDateTimePipe } from '../../../shared/pipes/ua-date-time.pipe';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { AuthService } from '../../../shared/services/auth.service';
import { EmployeeVersionsService } from '../../../shared/services/employee-versions.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { isIso, todayIso } from '../../../shared/utils/date.utils';
import {
  changedFieldsText,
  restorableRows,
  versionAuthor,
  versionBannerTitle,
  visibleSections,
} from '../../../shared/utils/employee-version.utils';
import { RestoreDialogComponent } from './restore-dialog/restore-dialog.component';

/**
 * «Дані станом на дату»: the card of an employee as it was saved — on a chosen date (?date=) or in one version
 * (?version=, opened from «Історія змін») — read-only, with what differs from the card now and what the version
 * changed («було → стало»). From here earlier data is restored: the whole card or chosen fields.
 */
@Component({
  selector: 'app-employee-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiIconComponent,
    UiButtonComponent,
    UiButtonLinkDirective,
    UiDateInputComponent,
    UiSegmentedComponent,
    UiSkeletonListComponent,
    UiEmptyStateComponent,
    UiAlertComponent,
    UiBadgeComponent,
    UiMenuComponent,
    UaDatePipe,
    UaDateTimePipe,
    RestoreDialogComponent,
  ],
  templateUrl: './employee-history.component.html',
})
export class EmployeeHistoryComponent {
  private readonly versionsService = inject(EmployeeVersionsService);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  /** Route parameter: the employee. */
  readonly id = input.required<string>();
  /** ?date=YYYY-MM-DD — «станом на». */
  readonly date = input<string>();
  /** ?version=<id> — one version, opened from the list or from «Історія змін». */
  readonly version = input<string>();

  protected readonly today = todayIso();
  protected readonly modes = VERSION_VIEW_MODES;
  protected readonly tones = VERSION_SOURCE_TONES;
  protected readonly author = versionAuthor;
  protected readonly fieldsText = changedFieldsText;

  /** The date in the picker: follows the address, changes freely until «Показати». */
  protected readonly pickedDate = linkedSignal(() => this.asOfDate() ?? '');
  protected readonly dateError = computed(() => {
    const d = this.pickedDate();
    if (!d) return '';
    if (!isIso(d)) return 'Вкажіть дату у форматі ДД.ММ.РРРР';
    return d > this.today ? 'Дата ще не настала — оберіть сьогоднішню або ранішу' : '';
  });

  private readonly asOfDate = computed(() => {
    const d = this.date();
    return d && isIso(d) && d <= this.today ? d : undefined;
  });

  protected readonly versions = this.versionsService.listResource(() => this.id());
  /** Without a date and a version the page shows the data of today. */
  protected readonly card = this.versionsService.cardResource(() => ({
    employeeId: this.id(),
    version: this.version() || undefined,
    date: this.version() ? undefined : (this.asOfDate() ?? this.today),
  }));
  protected readonly view = computed<VersionCard | null>(() =>
    this.card.hasValue() ? (this.card.value() ?? null) : null,
  );
  protected readonly loadError = computed(() => {
    const err = this.card.error();
    return err ? apiErrorMessage(err, 'Не вдалося завантажити збережені дані картки') : '';
  });

  protected readonly mode = signal<VersionViewMode>('all');
  protected readonly sections = computed(() => visibleSections(this.view(), this.mode()));
  protected readonly bannerTitle = computed(() => {
    const v = this.view();
    return v ? versionBannerTitle(v) : '';
  });
  protected readonly canRestore = computed(
    () => this.auth.canEdit() && restorableRows(this.view()).length > 0,
  );

  /** The version whose data are being restored (the window is open while it is set). */
  protected readonly restoring = signal<VersionCard | null>(null);

  /** «Повернути ці дані…» of the list: the window opens as soon as that version is on the screen. */
  private readonly restoreOnOpen = signal('');

  constructor() {
    effect(() => {
      const wanted = this.restoreOnOpen();
      const v = this.view();
      if (!wanted || v?.version.id !== wanted || this.card.isLoading()) return;
      untracked(() => {
        this.restoreOnOpen.set('');
        if (this.canRestore()) this.restoring.set(v);
      });
    });
  }

  protected showAsOf() {
    if (!this.pickedDate() || this.dateError()) return;
    void this.router.navigate(['/employees', this.id(), 'history'], {
      queryParams: { date: this.pickedDate() },
    });
  }

  protected showToday() {
    void this.router.navigate(['/employees', this.id(), 'history']);
  }

  protected openVersion(v: VersionSummary) {
    void this.router.navigate(['/employees', this.id(), 'history'], {
      queryParams: { version: v.id },
    });
  }

  protected isOpen(v: VersionSummary) {
    return this.view()?.version.id === v.id;
  }

  /** The menu of a version in the list. */
  protected versionActions(v: VersionSummary): MenuAction[] {
    const actions: MenuAction[] = [
      {
        label: 'Відкрити й порівняти',
        icon: 'eye',
        hint: 'Картка в цій версії та «було → стало»',
        run: () => this.openVersion(v),
      },
    ];
    if (this.auth.canEdit() && !v.current) {
      actions.push({
        label: 'Повернути ці дані…',
        icon: 'refresh',
        hint: 'Усю картку або окремі поля — новою версією',
        run: () => {
          this.restoreOnOpen.set(v.id);
          this.openVersion(v);
        },
      });
    }
    return actions;
  }

  protected restore() {
    this.restoring.set(this.view());
  }

  /** After a restore: the list has a new version, the page shows the card of today. */
  protected async restored() {
    this.restoring.set(null);
    this.versions.reload();
    if (this.version() || this.date())
      await this.router.navigate(['/employees', this.id(), 'history']);
    else this.card.reload();
  }
}
