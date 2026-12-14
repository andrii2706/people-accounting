import { AuthService } from '../../../shared/services/auth.service';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type {
  EntityOperational,
  OperationalReport,
} from '../../../shared/interfaces/report.interface';
import type { MenuAction } from '../../../shared/interfaces/ui.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { operationalTotal } from '../../../shared/utils/report.utils';
import { LettersService } from '../../../shared/services/letters.service';
import { NavigationStateService } from '../../../shared/services/navigation-state.service';
import { ReportsService } from '../../../shared/services/reports.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { todayIso } from '../../../shared/utils/date.utils';
import { injectQueryParamsUpdate, orEmpty } from '../../../shared/utils/router.utils';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { tckOption } from '../../../shared/utils/tck.utils';
import { OPERATIONAL_COLUMNS } from '../../../shared/constants/report-table.constants';
import {
  UiButtonComponent,
  UiButtonLinkDirective,
  UiDateInputComponent,
  UiIconComponent,
  UiMenuComponent,
  UiPageHeaderComponent,
  UiSkeletonListComponent,
  UiSelectComponent,
  UiToastService,
} from '@mr/ui';

@Component({
  selector: 'app-operational',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiDateInputComponent,
    UiPageHeaderComponent,
    UiIconComponent,
    LegalEntityFilterComponent,
    UiSelectComponent,
    UiButtonComponent,
    UiButtonLinkDirective,
    UiMenuComponent,
    UiSkeletonListComponent,
  ],
  templateUrl: './operational.component.html',
})
export class OperationalComponent {
  protected readonly auth = inject(AuthService);
  private readonly lettersService = inject(LettersService);
  protected readonly reportsService = inject(ReportsService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);

  protected readonly today = todayIso();
  /** Number columns: short headers, the full titles in the tooltips. */
  protected readonly columns = OPERATIONAL_COLUMNS;
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly isLoading = inject(NavigationStateService).isNavigating;

  /** Report from operationalReportResolver; the date lives in the ?date= query parameter. */
  readonly report = input.required<OperationalReport>();
  protected readonly date = computed(() => this.report().date);
  protected readonly rows = computed(() => this.report().rows);
  protected readonly busy = signal(false);
  private readonly dict = inject(DictionariesService);
  /** ?entity= — one legal entity; with several, the document needs one. */
  readonly entity = input<string, string | undefined>('', { transform: orEmpty });
  protected readonly needsEntity = computed(
    () => this.dict.severalLegalEntities() && !this.entity(),
  );
  /** The TCK the report goes to; empty — the server takes the one where most employees are registered. */
  protected readonly tckId = signal('');
  protected readonly tckOptions = computed(() => this.dict.activeTcks().map(tckOption));
  protected readonly downloadUrl = computed(() =>
    this.reportsService.operationalDocxUrl(this.date(), this.entity()),
  );
  protected readonly files = inject(FileDownloadService);
  /** «Кандидати на бронювання» (A9) on the date of the report, of the legal entity chosen. */
  protected readonly candidatesUrl = computed(() =>
    this.reportsService.reservationCandidatesDocxUrl(this.date(), this.entity()),
  );
  /**
   * Several legal entities and none chosen: the report is made in the name of a legal entity, so each one gets its
   * own document and letter here (null — being counted).
   */
  protected readonly perEntity = signal<EntityOperational[] | null>(null);
  /** The legal entity whose letter is being registered. */
  protected readonly registering = signal('');

  constructor() {
    effect(() => {
      const date = this.date();
      if (this.needsEntity()) void this.loadPerEntity(date);
      else this.perEntity.set(null);
    });
  }

  private async loadPerEntity(date: string) {
    this.perEntity.set(null);
    const entities = this.dict.legalEntities();
    const totals = await Promise.all(
      entities.map((e) =>
        firstValueFrom(this.reportsService.operational(date, e.id)).then(
          (r) => operationalTotal(r.rows),
          () => null,
        ),
      ),
    );
    if (date !== this.date() || !this.needsEntity()) return;
    this.perEntity.set(
      entities.map((e, i) => ({
        id: e.id,
        name: e.shortName || e.fullName,
        edrpou: e.edrpou,
        total: totals[i] ?? null,
      })),
    );
  }

  /** The actions of one legal entity: its document, its letter. */
  protected entityActions(row: EntityOperational): MenuAction[] {
    const url = this.reportsService.operationalDocxUrl(this.date(), row.id);
    const actions: MenuAction[] = [
      {
        label: 'Відомість .docx',
        icon: 'download',
        disabled: this.files.busy() === url,
        run: () => this.files.download(url, 'vidomist.docx'),
      },
    ];
    if (this.auth.canEdit()) {
      actions.push({
        label: 'Зареєструвати лист',
        icon: 'mail',
        hint: 'Вихідний номер, лист і опис вкладення — від імені цієї юрособи',
        disabled: !!this.registering(),
        run: () => this.register(row.id),
      });
    }
    return actions;
  }

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected setDate(date: string) {
    // the field reports every keystroke — react only to a complete date or clearing
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    void this.updateQuery({ date: date && date !== this.today ? date : '' });
  }

  protected async register(entityId = this.entity()) {
    this.busy.set(true);
    this.registering.set(entityId);
    try {
      const letter = await this.lettersService.createReport({
        type: 'OPERATIONAL_REPORT',
        reportDate: this.date(),
        legalEntityId: entityId || undefined,
        tckId: this.tckId() || undefined,
      });
      this.toast.success(`Зареєстровано вих. № ${letter.number}`);
      await this.router.navigate(['/letters', letter.id]);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.busy.set(false);
      this.registering.set('');
    }
  }
}
