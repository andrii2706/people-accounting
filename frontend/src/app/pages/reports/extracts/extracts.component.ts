import { AuthService } from '../../../shared/services/auth.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ReportSwitchComponent } from '../../../shared/components/report-switch/report-switch.component';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import {
  EXTRACT_SECTION_SHORT,
  EXTRACT_SECTIONS,
  LIST_SECTION_ORDER,
} from '../../../shared/constants/lists.constants';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import type { ListSection } from '../../../shared/interfaces/dictionary.interface';
import type { TckExtractSummary } from '../../../shared/interfaces/report.interface';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { LettersService } from '../../../shared/services/letters.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { NavigationStateService } from '../../../shared/services/navigation-state.service';
import { ReportsService } from '../../../shared/services/reports.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { todayIso } from '../../../shared/utils/date.utils';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { extractCount, groupsOfSections, splitTck } from '../../../shared/utils/lists-view.utils';
import { injectQueryParamsUpdate, orEmpty } from '../../../shared/utils/router.utils';
import {
  UiDateInputComponent,
  UiMenuComponent,
  UiIconComponent,
  UiPageHeaderComponent,
  UiToastService,
} from '@mr/ui';

/**
 * Extracts from the lists for every TCK: each TCK gets «ВИТЯГ ІЗ СПИСКІВ» only about the people
 * registered there — officers, liable for service (rank-and-file), women, conscripts.
 */
@Component({
  selector: 'app-extracts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiDateInputComponent,
    UiPageHeaderComponent,
    UiIconComponent,
    LegalEntityFilterComponent,
    ReportSwitchComponent,
    RouterLink,
    UaDatePipe,
    UiMenuComponent,
  ],
  templateUrl: './extracts.component.html',
})
export class ExtractsComponent {
  protected readonly auth = inject(AuthService);
  private readonly reportsService = inject(ReportsService);
  protected readonly lettersService = inject(LettersService);
  protected readonly files = inject(FileDownloadService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);
  private readonly dict = inject(DictionariesService);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly isLoading = inject(NavigationStateService).isNavigating;

  /** extractsResolver */
  readonly extracts = input.required<TckExtractSummary[]>();
  readonly date = input<string, string | undefined>('', { transform: orEmpty });
  readonly entity = input<string, string | undefined>('', { transform: orEmpty });

  protected readonly today = todayIso();
  protected readonly reportDate = computed(() => this.date() || this.today);
  protected readonly sectionOptions = EXTRACT_SECTIONS;
  protected readonly sectionOrder = LIST_SECTION_ORDER;
  protected readonly sectionShort = EXTRACT_SECTION_SHORT;
  protected readonly sectionTitle = Object.fromEntries(
    EXTRACT_SECTIONS.map((o) => [o.value, o.label]),
  ) as Record<ListSection, string>;
  /** Which lists go into the extracts (all four by default). */
  protected readonly sections = signal<ReadonlySet<ListSection>>(new Set(LIST_SECTION_ORDER));
  /** Several legal entities and none chosen: every row is an extract from the legal entity of its people. */
  protected readonly perEntity = computed(() => this.dict.severalLegalEntities() && !this.entity());

  protected readonly rows = computed(() =>
    this.extracts().map((item) => ({
      item,
      count: extractCount(item, this.sections()),
      tck: splitTck(item.tckName),
    })),
  );
  protected readonly totals = computed(() => {
    const totals = Object.fromEntries(LIST_SECTION_ORDER.map((s) => [s, 0])) as Record<
      ListSection,
      number
    >;
    for (const { item } of this.rows())
      for (const s of LIST_SECTION_ORDER) totals[s] += item.sections[s];
    return totals;
  });
  protected readonly grandTotal = computed(() => this.rows().reduce((sum, r) => sum + r.count, 0));
  protected readonly busyTck = signal<string | null>(null);
  protected readonly rowKey = rowKey;

  protected setDate(date: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    void this.updateQuery({ date: date && date !== this.today ? date : '' });
  }

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected toggleSection(section: ListSection) {
    this.sections.update((set) => {
      const next = new Set(set);
      if (!next.delete(section)) next.add(section);
      return next.size ? next : set;
    });
  }

  /** The legal entity an extract of this row goes from (the chosen one, or the row's own). */
  protected entityOf(item: TckExtractSummary) {
    return this.entity() || item.legalEntityId || '';
  }

  /** The extract for one TCK: the chosen lists, or only `section`. */
  protected docxUrl(item: TckExtractSummary, section?: ListSection) {
    return this.reportsService.listsDocxUrl({
      date: this.reportDate(),
      tck: item.tckId ?? '',
      groups: groupsOfSections(section ? new Set([section]) : this.sections()),
      entity: this.entityOf(item),
    });
  }

  /** Downloads the extract; the reason it cannot be made is shown, not saved as a file. */
  protected downloadExtract(item: TckExtractSummary, section?: ListSection) {
    void this.files.download(this.docxUrl(item, section), 'vytiah.docx');
  }

  /** A row whose people have no legal entity while there are several: an extract cannot be made yet. */
  protected withoutEntity(item: TckExtractSummary) {
    return this.dict.severalLegalEntities() && !this.entityOf(item);
  }

  /**
   * Everything that can be done with a row — in its menu: the extract (all chosen lists or one of them), the
   * registration, and the documents of the last registered letter.
   */
  protected rowActions(item: TckExtractSummary, count: number): MenuAction[] {
    const actions: MenuAction[] = [];
    const ready = !!item.tckId && !!count && !this.withoutEntity(item);
    if (ready) {
      actions.push({
        label: 'Витяг .docx',
        icon: 'download',
        hint: 'Обрані списки, без реєстрації',
        disabled: this.files.busy() === this.docxUrl(item),
        run: () => this.downloadExtract(item),
      });
      const filled = LIST_SECTION_ORDER.filter((s) => this.sections().has(s) && item.sections[s]);
      if (filled.length > 1)
        for (const s of filled)
          actions.push({
            label: `Лише ${this.sectionTitle[s].toLowerCase()} (${item.sections[s]})`,
            icon: 'file',
            run: () => this.downloadExtract(item, s),
          });
      if (this.auth.canEdit())
        actions.push({
          label: 'Зареєструвати лист',
          icon: 'mail',
          hint:
            this.busyTck() === rowKey(item) ? 'Реєструється…' : 'Вихідний номер і дата — у журнал',
          disabled: !!this.busyTck(),
          run: () => this.register(item),
        });
    }
    const l = item.lastLetter;
    if (l)
      actions.push(
        { label: `Відкрити лист № ${l.number}`, icon: 'eye', link: ['/letters', l.id] },
        {
          label: 'Супровідний лист',
          icon: 'file',
          run: () => this.files.download(this.lettersService.reconciliationUrl(l.id, 'cover')),
        },
        {
          label: 'Усе одним архівом .zip',
          icon: 'download',
          hint: 'Супровідний, витяг, опис ф. 107, наклейка',
          run: () => this.files.download(this.lettersService.reconciliationUrl(l.id, 'all')),
        },
        {
          label: 'Опис вкладення ф. 107',
          icon: 'file',
          run: () => this.files.download(this.lettersService.reconciliationUrl(l.id, 'inventory')),
        },
        {
          label: 'Конверт / наклейка',
          icon: 'printer',
          hint: 'Відкриється сторінка друку',
          run: () => window.open(this.lettersService.labelsPrintUrl([l.id]), '_blank', 'noopener'),
        },
      );
    return actions;
  }

  /** Registers the extract as an outgoing letter to the TCK — it gets a number and a date. */
  protected async register(item: TckExtractSummary) {
    if (!item.tckId) return;
    this.busyTck.set(rowKey(item));
    try {
      const groups = groupsOfSections(this.sections());
      const letter = await this.lettersService.createReport({
        type: 'LISTS',
        reportDate: this.reportDate(),
        tckId: item.tckId,
        byTck: true,
        groups: groups.length ? groups : undefined,
        legalEntityId: this.entityOf(item) || undefined,
      });
      this.toast.success(`Витяг для ${item.tckName}: вих. № ${letter.number}`);
      await this.router.navigate(['/letters', letter.id]);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.busyTck.set(null);
    }
  }
}

/** A row of the overview: a TCK and the legal entity of the extract. */
export const rowKey = (item: TckExtractSummary) =>
  `${item.tckId ?? ''}|${item.legalEntityId ?? ''}`;
