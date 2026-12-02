import { AuthService } from '../../../shared/services/auth.service';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { debounceTime, distinctUntilChanged, skip } from 'rxjs';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import type {
  EmployeeList,
  EmployeeListItem,
  EmployeeView,
} from '../../../shared/interfaces/employee.interface';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { NavigationStateService } from '../../../shared/services/navigation-state.service';
import { ReportsService } from '../../../shared/services/reports.service';
import { injectQueryParamsUpdate, orEmpty } from '../../../shared/utils/router.utils';
import { EmployeePreviewComponent } from '../employee-preview/employee-preview.component';
import { InViewDirective } from '../../../shared/directives/in-view.directive';
import {
  EMPLOYEE_LIST_PAGE_SIZE,
  EMPLOYEE_VIEWS,
} from '../../../shared/constants/employee.constants';
import { todayIso } from '../../../shared/utils/date.utils';
import {
  hasDanger,
  isDismissed,
  initials,
  dismissalNoticeText,
  matchesView,
  statusBadges,
  warningCount,
} from '../../../shared/utils/employee-list.utils';
import {
  UiButtonComponent,
  UiButtonLinkDirective,
  UiIconComponent,
  UiMenuComponent,
  UiToastService,
} from '@mr/ui';
import { LettersService } from '../../../shared/services/letters.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { lettersCreatedMessage } from '../../../shared/utils/notice-letter.utils';

/**
 * Employee list. Data comes from employeeListResolver (everyone, dismissed included); the search, group and
 * category live in the URL (a filtered list can be bookmarked). The tabs filter the loaded list in the browser,
 * so switching them is instant and every tab shows its count.
 */
@Component({
  selector: 'app-employee-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiIconComponent,
    UiMenuComponent,
    UaDatePipe,
    EmployeePreviewComponent,
    InViewDirective,
    LegalEntityFilterComponent,
    UiButtonComponent,
    UiButtonLinkDirective,
  ],
  templateUrl: './employee-list.component.html',
})
export class EmployeeListComponent {
  protected readonly auth = inject(AuthService);
  protected readonly dict = inject(DictionariesService);
  private readonly reportsService = inject(ReportsService);
  private readonly lettersService = inject(LettersService);
  protected readonly files = inject(FileDownloadService);
  private readonly toast = inject(UiToastService);
  private readonly router = inject(Router);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly isLoading = inject(NavigationStateService).isNavigating;

  readonly list = input.required<EmployeeList>();

  readonly search = input<string, string | undefined>('', { transform: orEmpty });
  readonly status = input<string, string | undefined>('', { transform: orEmpty });
  readonly group = input<string, string | undefined>('', { transform: orEmpty });
  readonly category = input<string, string | undefined>('', { transform: orEmpty });
  /** ?entity= — employees of one legal entity. */
  readonly entity = input<string, string | undefined>('', { transform: orEmpty });
  readonly view = input<string, string | undefined>('', { transform: orEmpty });
  /** Old links: ?warnings=1 is the «Потребують уваги» tab. */
  readonly warnings = input<string, string | undefined>('', { transform: orEmpty });

  protected readonly views = EMPLOYEE_VIEWS;
  protected readonly currentView = computed<EmployeeView>(() => {
    // old links: ?status=dismissed is the «Звільнені» tab
    if (this.status() === 'dismissed') return 'dismissed';
    if (this.warnings() === '1') return 'attention';
    const v = this.view() as EmployeeView;
    return EMPLOYEE_VIEWS.some((x) => x.value === v) ? v : 'all';
  });

  /** Search box text — local; it reaches the URL with a debounce. */
  protected readonly searchText = linkedSignal(() => this.search());

  /** Everyone matching the search / group / category, before the tab filter. */
  private readonly loaded = computed(() => this.list().items);
  protected readonly items = computed(() => {
    const today = todayIso();
    return this.loaded().filter((e) => matchesView(e, this.currentView(), today));
  });
  protected readonly workingCount = computed(() => {
    const today = todayIso();
    return this.loaded().filter((e) => !isDismissed(e, today)).length;
  });
  /**
   * Rows are drawn in portions of EMPLOYEE_LIST_PAGE_SIZE: a thousand rows at once is ~30 000 DOM nodes and seconds of work
   * on an office laptop. The next portion is added when the end of the table scrolls into view.
   */
  protected readonly shownCount = linkedSignal({
    source: this.items,
    computation: () => EMPLOYEE_LIST_PAGE_SIZE,
  });
  protected readonly shown = computed(() => this.items().slice(0, this.shownCount()));
  protected readonly hasMore = computed(() => this.shownCount() < this.items().length);

  protected showMore() {
    if (this.hasMore()) this.shownCount.update((n) => n + EMPLOYEE_LIST_PAGE_SIZE);
  }

  protected readonly counts = computed(() => {
    const all = this.loaded();
    const today = todayIso();
    return new Map<EmployeeView, number>(
      EMPLOYEE_VIEWS.map((v) => [
        v.value,
        all.filter((e) => matchesView(e, v.value, today)).length,
      ]),
    );
  });
  /** Working employees on the registration lists (the dismissed are counted separately). */
  protected readonly onListsCount = computed(() => {
    const today = todayIso();
    return this.loaded().filter((e) => e.onLists && !isDismissed(e, today)).length;
  });

  /** «Звільнені» as an .xlsx (the same search and legal entity). */
  protected readonly dismissedXlsxUrl = computed(() => {
    const params = new URLSearchParams();
    if (this.entity()) params.set('legalEntityId', this.entity());
    if (this.search()) params.set('search', this.search());
    const q = params.toString();
    return `api/employees/dismissed.xlsx${q ? `?${q}` : ''}`;
  });
  protected readonly dismissedView = computed(() => this.currentView() === 'dismissed');
  protected readonly dismissalNoticeText = dismissalNoticeText;

  /** The full lists need one legal entity: the filter, or the only one there is. */
  protected readonly exportUrl = computed(() =>
    this.dict.severalLegalEntities() && !this.entity()
      ? null
      : this.reportsService.listsDocxUrl({ entity: this.entity() }),
  );

  /** Selected rows (bulk actions); reset when the list changes. */
  protected readonly selected = linkedSignal<EmployeeListItem[], ReadonlySet<string>>({
    source: this.items,
    computation: (items, previous) => {
      const ids = new Set(items.map((i) => i.id));
      return new Set([...(previous?.value ?? [])].filter((id) => ids.has(id)));
    },
  });
  protected readonly allSelected = computed(
    () => this.items().length > 0 && this.items().every((i) => this.selected().has(i.id)),
  );
  /** An extract is formed for one legal entity — the selected people must belong to the same one. */
  protected readonly selectedExtractUrl = computed(() => {
    const ids = this.selected();
    const entities = new Set(
      this.loaded()
        .filter((e) => ids.has(e.id))
        .map((e) => e.legalEntityId),
    );
    if (entities.size > 1) return null;
    const [entity] = entities;
    return this.reportsService.listsDocxUrl({ ids: [...ids], entity: entity ?? '' });
  });

  /** «Сформувати лист ТЦК» is being made for the selected employees. */
  protected readonly creatingLetter = signal(false);

  /**
   * «Сформувати лист ТЦК»: the notices about the pending changes of the selected employees — one letter per legal
   * entity and TCK. One letter opens at once; several — the list of the notice letters. Employees without changes
   * are left out (the toast says how many).
   */
  protected async createLetter() {
    const ids = [...this.selected()];
    if (!ids.length || this.creatingLetter()) return;
    this.creatingLetter.set(true);
    try {
      const letters = await this.lettersService.createChangeNotices(ids);
      this.selected.set(new Set());
      this.toast.success(lettersCreatedMessage(letters, ids.length));
      if (letters.length === 1) await this.router.navigate(['/letters', letters[0].id]);
      else await this.router.navigate(['/letters'], { queryParams: { type: 'CHANGE_NOTICE' } });
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.creatingLetter.set(false);
    }
  }

  /** Employee shown in the side panel. */
  protected readonly previewId = signal<string | null>(null);
  protected readonly previewItem = computed(
    () => this.loaded().find((e) => e.id === this.previewId()) ?? null,
  );

  protected readonly groupOptions = computed(() => [
    ...(this.dict.dictionaries()?.listGroups ?? []).map((g) => ({
      value: g.value,
      label: `${g.value} — ${g.label}`,
    })),
    { value: 'NONE', label: 'Не на обліку / не заповнено' },
  ]);
  protected readonly categoryOptions = computed(() =>
    (this.dict.dictionaries()?.dutyCategories ?? []).map((c) => ({
      value: c.value,
      label: c.label,
    })),
  );
  protected readonly groupLabel = computed(
    () => this.groupOptions().find((o) => o.value === this.group())?.label ?? '',
  );
  protected readonly categoryLabel = computed(
    () => this.categoryOptions().find((o) => o.value === this.category())?.label ?? '',
  );

  protected readonly initials = initials;
  protected readonly statusBadges = statusBadges;
  protected readonly warningCount = warningCount;
  protected readonly hasDanger = hasDanger;

  constructor() {
    toObservable(this.searchText)
      .pipe(
        skip(1),
        debounceTime(350),
        distinctUntilChanged(),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((search) => {
        if (search !== this.search()) void this.updateQuery({ search: search.trim() });
      });
  }

  protected setView(view: EmployeeView) {
    this.previewId.set(null);
    void this.updateQuery({ status: '', view: view === 'all' ? '' : view, warnings: '' });
  }

  protected setGroup(group: string) {
    void this.updateQuery({ group });
  }

  protected setCategory(category: string) {
    void this.updateQuery({ category });
  }

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected toggle(id: string) {
    this.selected.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected toggleAll() {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.items().map((i) => i.id)));
  }

  protected clearSelection() {
    this.selected.set(new Set());
  }

  /** The «⋯» menu of a row (a click on the row itself opens the preview too). */
  protected employeeActions(item: EmployeeListItem, previewed: boolean): MenuAction[] {
    const actions: MenuAction[] = [
      {
        label: previewed ? 'Сховати перегляд' : 'Переглянути',
        icon: 'eye',
        run: () => this.preview(item),
      },
    ];
    if (this.auth.canEdit())
      actions.push(
        { label: 'Редагувати', icon: 'edit', run: () => this.edit(item) },
        {
          label: 'Копіювати',
          icon: 'copy',
          hint: 'Нова картка з тими самими даними',
          run: () => this.copy(item),
        },
      );
    return actions;
  }

  protected preview(item: EmployeeListItem) {
    this.previewId.set(this.previewId() === item.id ? null : item.id);
  }

  protected edit(item: EmployeeListItem) {
    void this.router.navigate(['/employees', item.id, 'edit']);
  }

  protected copy(item: EmployeeListItem) {
    void this.router.navigate(['/employees', 'new'], { queryParams: { copy: item.id } });
  }
}
