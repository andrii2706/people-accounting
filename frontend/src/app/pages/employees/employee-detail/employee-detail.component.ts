import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { tckOption } from '../../../shared/utils/tck.utils';
import { form, FormField, maxLength, required, submit, validate } from '@angular/forms/signals';
import { httpResource } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { CategoryBadgeComponent } from '../../../shared/components/category-badge/category-badge.component';
import { GroupBadgeComponent } from '../../../shared/components/group-badge/group-badge.component';
import { LetterStatusBadgeComponent } from '../../../shared/components/letter-status-badge/letter-status-badge.component';
import { DeliveryLineComponent } from '../../../shared/components/delivery-line/delivery-line.component';
import { WarningsListComponent } from '../../../shared/components/warnings-list/warnings-list.component';
import type { EmployeeDetails } from '../../../shared/interfaces/employee.interface';
import { UaDateTimePipe } from '../../../shared/pipes/ua-date-time.pipe';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { isConscriptCode, isOfficerRank, vosForRank } from '../../../shared/utils/rank.utils';
import { EmployeesService } from '../../../shared/services/employees.service';
import { LettersService } from '../../../shared/services/letters.service';
import type {
  EmployeeNotice,
  ExternalNoticeForm,
} from '../../../shared/interfaces/letter.interface';
import {
  EMPTY_EXTERNAL_NOTICE,
  EXTERNAL_NOTICE_TYPES,
} from '../../../shared/constants/letter.constants';
import { todayIso } from '../../../shared/utils/date.utils';
import { assignedVehicleRows } from '../../../shared/utils/vto.utils';
import { injectAssignedVehicle } from '../../../shared/utils/vto-vehicle.utils';
import { staffNoticeRows } from '../../../shared/utils/letter.utils';
import type { StaffNoticeRow } from '../../../shared/interfaces/letter.interface';
import { ReportsService } from '../../../shared/services/reports.service';
import { apiErrorMessage, formSubmitErrors } from '../../../shared/utils/api-error.utils';
import { injectRouteRefresh } from '../../../shared/utils/router.utils';
import type { InfoRow, InfoSection, MenuAction } from '../../../shared/interfaces/ui.interface';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import type { NotificationStatus } from '../../../shared/interfaces/organization.interface';
import {
  UiButtonComponent,
  UiButtonLinkDirective,
  UiConfirmService,
  UiDateInputComponent,
  UiFormFieldComponent,
  UiIconComponent,
  UiMenuComponent,
  UiSelectComponent,
  UiToastService,
} from '@mr/ui';
import { ContactsDialogComponent } from './contacts-dialog/contacts-dialog.component';
import { PassportDialogComponent } from './passport-dialog/passport-dialog.component';
import { TckDialogComponent } from './tck-dialog/tck-dialog.component';
import { EmployeeFilesComponent } from './employee-files/employee-files.component';
import type { EmployeeDialog } from '../../../shared/interfaces/ui.interface';
import {
  contactHistoryLines,
  lastChange,
  previousTcks,
  sinceText,
} from '../../../shared/utils/field-history.utils';
import {
  ACTUAL_AS_REGISTERED,
  CONTACT_HISTORY_LABELS,
} from '../../../shared/constants/employee.constants';

@Component({
  selector: 'app-employee-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiIconComponent,
    CategoryBadgeComponent,
    GroupBadgeComponent,
    LetterStatusBadgeComponent,
    DeliveryLineComponent,
    WarningsListComponent,
    UaDatePipe,
    UaDateTimePipe,
    FormField,
    UiFormFieldComponent,
    UiDateInputComponent,
    UiSelectComponent,
    ContactsDialogComponent,
    PassportDialogComponent,
    TckDialogComponent,
    EmployeeFilesComponent,
    UiButtonComponent,
    UiButtonLinkDirective,
    UiMenuComponent,
  ],
  templateUrl: './employee-detail.component.html',
})
export class EmployeeDetailComponent {
  private readonly dialogs = inject(UiConfirmService);
  private readonly employeesService = inject(EmployeesService);
  protected readonly lettersService = inject(LettersService);
  protected readonly files = inject(FileDownloadService);
  private readonly reportsService = inject(ReportsService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);
  protected readonly dict = inject(DictionariesService);
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  /** Card from employeeDetailsResolver; after changes the resolver is re-run (refresh). */
  readonly employee = input.required<EmployeeDetails>();
  /** Stored notices sent to the TCK (employeeNoticesResolver). */
  readonly notices = input.required<EmployeeNotice[]>();
  protected readonly e = computed(() => this.employee());
  private readonly refresh = injectRouteRefresh();

  protected readonly showAudit = signal(false);
  /** The window open now: contacts, the passport or the TCK — each with the date of the change. */
  protected readonly dialog = signal<EmployeeDialog | null>(null);
  protected readonly showContactHistory = signal(false);
  protected readonly contactHistory = computed(() =>
    contactHistoryLines(this.e()?.fieldHistory, CONTACT_HISTORY_LABELS),
  );

  protected openDialog(dialog: EmployeeDialog) {
    this.dialog.set(dialog);
  }

  protected async dialogSaved() {
    this.dialog.set(null);
    await this.refresh();
  }
  protected readonly audit = this.employeesService.auditResource(() =>
    this.showAudit() ? this.id() : undefined,
  );

  protected readonly pendingChanges = computed(() =>
    (this.e()?.changes ?? []).filter((c) => !c.letter && !c.skipped),
  );
  protected readonly busy = signal(false);

  /** Hiring, transfers and dismissal with the notices about them — column 18 of the lists and extracts. */
  protected readonly staffNotices = computed(() => {
    const e = this.e();
    return e ? staffNoticeRows(e, this.notices()) : [];
  });

  protected readonly extractUrl = computed(() => {
    const e = this.e();
    return e?.derived.listGroup
      ? this.reportsService.listsDocxUrl({ ids: [e.id], entity: e.legalEntityId ?? '' })
      : null;
  });

  /** Mobilization term — for deferrals «до завершення мобілізації». */
  protected readonly mobilization = httpResource<NotificationStatus>(
    () => 'api/notifications/status',
  );

  /** «Закріплений транспорт» under the «Водій» line; loaded silently in the background. */
  protected readonly assignedVehicle = injectAssignedVehicle(() => {
    const e = this.e();
    return e?.legalEntityId ? { entityId: e.legalEntityId, employeeId: e.id } : undefined;
  });

  protected readonly sections = computed<InfoSection[]>(() => {
    const e = this.e();
    if (!e) return [];
    const d = (v: string | null | undefined) => (v ? v.split('-').reverse().join('.') : '');
    const join = (...parts: (string | null | undefined | false)[]) =>
      parts.filter((p): p is string => !!p && !!p.trim()).join(', ');
    const officer = isOfficerRank(this.dict.ranks(), e.rankCode, e.rankCustomComposition);
    const edit = this.auth.canEdit() && !e.dismissalDate;
    const conscript = isConscriptCode(e.rankCode);
    const mobilizationUntil = this.mobilization.value()?.mobilizationUntil;
    const documents = (e.militaryDocuments ?? [])
      .map((doc) =>
        join(
          doc.type,
          doc.series && `серія ${doc.series}`,
          doc.number && `№ ${doc.number}`,
          doc.issuedAt && `виданий ${d(doc.issuedAt)}`,
          doc.issuedBy,
          (doc.generatedDate || doc.generatedTime) &&
            `сформовано ${join(doc.generatedTime, d(doc.generatedDate)).replace(', ', ' ')}`,
        ),
      )
      .join('\n');
    const military: InfoRow[] = [
      { label: 'Перебуває на військовому обліку', value: e.militaryRegistered ? 'так' : 'ні' },
      { label: 'Військове звання', value: e.derived.rankTitle || (conscript ? 'призовник' : '') },
      { label: 'Склад', value: e.derived.compositionLabel },
      {
        label: 'ВОС',
        value: conscript
          ? 'не заповнюється'
          : (e.derived.vosText ??
            vosForRank(e.vos, this.dict.ranks(), e.rankCode, e.rankCustomComposition)),
      },
      {
        label: officer ? 'Розряд' : 'Категорія обліку',
        value: conscript ? '' : e.accountingCategory,
      },
      ...(officer ? [{ label: 'Склад (профіль підготовки)', value: e.trainingProfile }] : []),
      { label: 'Проходив військову службу', value: e.servedInArmy ? 'так' : 'ні' },
      { label: 'Водій (оператор, машиніст)', value: e.isDriver ? 'так' : 'ні' },
      ...assignedVehicleRows(this.assignedVehicle()),
      { label: 'Номер у реєстрі «Оберіг»', value: e.registryNumber },
      {
        label: 'ТЦК та СП, де перебуває на обліку',
        value: e.tck?.name ?? '',
        since: sinceText(e.tckRegisteredAt),
        action: edit ? { label: 'Змінити ТЦК', dialog: 'tck' } : undefined,
        earlier: previousTcks(e.fieldHistory),
      },
      { label: 'Військово-облікові документи', value: documents },
      {
        label: 'Придатність',
        value: join(e.fitness, e.fitnessBasis),
      },
      {
        label: 'ВЛК',
        value: join(
          e.fitnessDate && `пройдено ${d(e.fitnessDate)}`,
          e.nextVlkDate && `наступна ${d(e.nextVlkDate)}`,
        ),
      },
      {
        label: 'Бронювання',
        value: !e.reserved
          ? 'ні'
          : e.reservedBy === 'OTHER'
            ? join(
                'заброньований іншою юридичною особою',
                e.reservedByName &&
                  `${e.reservedByName}${e.reservedByEdrpou ? ` (ЄДРПОУ ${e.reservedByEdrpou})` : ''}`,
                e.reservationUntil && `до ${d(e.reservationUntil)}`,
                e.specialAccountingCertificate && `посв. № ${e.specialAccountingCertificate}`,
              )
            : join(
                e.reservationUntil && `до ${d(e.reservationUntil)}`,
                e.specialAccountingCertificate && `посв. № ${e.specialAccountingCertificate}`,
                'за нашим підприємством',
              ),
      },
      { label: 'Відстрочка від строкової служби', value: e.deferralConscriptionBasis },
      {
        label: 'Відстрочка від мобілізації',
        value: join(
          e.deferralMobilizationBasis,
          e.deferralUntilMobilizationEnd
            ? `до завершення мобілізації${mobilizationUntil ? ` (зараз — ${d(mobilizationUntil)})` : ''}`
            : e.deferralUntil && `до ${d(e.deferralUntil)}`,
        ),
      },
      ...(e.partTimeNotInQuota
        ? [{ label: 'Квота бронювання', value: 'не враховується — працює за сумісництвом' }]
        : []),
      { label: 'Служба в резерві (№ команди)', value: e.reserveTeamNumber },
      {
        label: 'Мобілізаційне розпорядження',
        value: e.mobilizationOrderDate ? `від ${d(e.mobilizationOrderDate)}` : '',
      },
      {
        label: 'Мобілізація',
        value: join(
          e.mobilizedAt && `з ${d(e.mobilizedAt)}`,
          e.mobilizationReleaseOrder && `наказ про увільнення № ${e.mobilizationReleaseOrder}`,
          e.demobilizedAt && `демобілізований ${d(e.demobilizedAt)}`,
          e.readmissionOrder && `наказ про допуск № ${e.readmissionOrder}`,
        ),
      },
      { label: 'Відомості про військову службу', value: e.militaryServiceInfo },
    ];
    const personal: InfoRow[] = [
      { label: 'Стать', value: e.gender === 'F' ? 'жіноча' : 'чоловіча' },
      {
        label: 'Дата народження',
        value: join(d(e.birthDate), e.derived.age !== null ? `${e.derived.age} р.` : ''),
      },
      { label: 'РНОКПП', value: e.rnokpp },
      { label: 'Табельний №', value: e.personnelNumber },
      {
        label: 'Телефон',
        value: e.phone,
        since: sinceText(lastChange(e.fieldHistory, 'phone')?.effectiveDate),
        action: edit ? { label: 'Змінити', dialog: 'contacts' } : undefined,
      },
      {
        label: 'Email',
        value: e.email,
        since: sinceText(lastChange(e.fieldHistory, 'email')?.effectiveDate),
      },
      {
        label: 'Зареєстроване місце проживання (за документами)',
        value: e.registeredAddress,
        since: sinceText(lastChange(e.fieldHistory, 'registeredAddress')?.effectiveDate),
        action: edit ? { label: 'Змінити', dialog: 'contacts' } : undefined,
      },
      e.actualAddress || !e.registeredAddress
        ? {
            label: 'Фактичне місце проживання',
            value: e.actualAddress,
            since: sinceText(lastChange(e.fieldHistory, 'actualAddress')?.effectiveDate),
          }
        : {
            label: 'Фактичне місце проживання',
            value: ACTUAL_AS_REGISTERED,
            muted: true,
            note: 'Не вказано — у повідомленнях і списках береться зареєстроване',
          },
      {
        label: 'Паспорт',
        since: sinceText(
          lastChange(e.fieldHistory, 'passport')?.effectiveDate ?? e.passportIssuedAt,
        ),
        action: edit ? { label: 'Новий паспорт', dialog: 'passport' } : undefined,
        value: join(
          e.passportNumber && (e.passportType === 'ID_CARD' ? 'ID-картка' : 'книжечка'),
          e.passportSeries,
          e.passportNumber && `№ ${e.passportNumber}`,
          e.passportIssuedAt && `виданий ${d(e.passportIssuedAt)}`,
          e.passportIssuedBy,
        ),
      },
      {
        label: 'Закордонний паспорт',
        value: join(
          e.foreignPassportSeries,
          e.foreignPassportNumber && `№ ${e.foreignPassportNumber}`,
          e.foreignPassportIssuedAt && `виданий ${d(e.foreignPassportIssuedAt)}`,
          e.foreignPassportValidUntil && `дійсний до ${d(e.foreignPassportValidUntil)}`,
          e.foreignPassportIssuedBy,
        ),
      },
      {
        label: (e.educations?.length ?? 0) > 1 ? 'Освіта (усі документи)' : 'Освіта',
        value: e.educations?.length
          ? e.educations
              .map((ed) =>
                join(
                  ed.level,
                  ed.institution,
                  ed.specialty && `спеціальність «${ed.specialty}»`,
                  ed.document,
                  ed.documentDate && `від ${d(ed.documentDate)}`,
                ),
              )
              .join('\n')
          : join(
              e.educationLevel,
              e.educationSpecialty,
              e.educationDocument,
              d(e.educationDocumentDate),
            ),
      },
      { label: 'Сімейний стан', value: this.dict.maritalLabel(e.maritalStatus, e.gender) },
    ];
    const positions = [...(e.positions ?? [])]
      .sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
      .map((p, i, all) =>
        join(
          `${p.position}${i === all.length - 1 ? ' (поточна)' : ''}`,
          p.department,
          p.since && `з ${d(p.since)}`,
          (p.orderNumber || p.orderDate) &&
            `${p.orderDocName || 'наказ'}${p.orderNumber ? ` № ${p.orderNumber}` : ''}${p.orderDate ? ` від ${d(p.orderDate)}` : ''}`,
        ),
      )
      .join('\n');
    const work: InfoRow[] = [
      {
        label: 'Прийнятий на роботу',
        value: join(
          d(e.hireDate),
          (e.hireOrderNumber || e.hireOrderDate) &&
            `${e.hireOrderDocName || 'наказ'}${e.hireOrderNumber ? ` № ${e.hireOrderNumber}` : ''}${e.hireOrderDate ? ` від ${d(e.hireOrderDate)}` : ''}`,
        ),
      },
      { label: 'Посади', value: positions || join(e.position, e.department) },
      {
        label: 'Звільнений',
        value: e.dismissalDate
          ? join(
              d(e.dismissalDate),
              (e.dismissalOrderNumber || e.dismissalOrderDate) &&
                `${e.dismissalOrderDocName || 'наказ'}${e.dismissalOrderNumber ? ` № ${e.dismissalOrderNumber}` : ''}${e.dismissalOrderDate ? ` від ${d(e.dismissalOrderDate)}` : ''}`,
            )
          : 'ні',
      },
      {
        label: 'Ознайомлений з правилами військового обліку',
        value: e.rulesAcknowledgedAt ? d(e.rulesAcknowledgedAt) : 'ні',
        note: e.rulesAcknowledgedAt
          ? undefined
          : 'Під особистий підпис (п. 34 Порядку) — аркуш і правила у списку працівників',
      },
    ];
    return [
      { title: 'Військово-облікові дані', rows: military },
      { title: 'Особиста інформація', rows: personal },
      { title: 'Робота', rows: work },
    ];
  });

  protected relationLabel(value: string) {
    return this.dict.dictionaries()?.familyRelations.find((r) => r.value === value)?.label ?? value;
  }

  protected async createNotice() {
    const e = this.e();
    if (!e) return;
    if (!e.tckId) {
      this.toast.error(
        'Вкажіть ТЦК працівника — без нього не зрозуміло, куди надсилати повідомлення.',
      );
      return;
    }
    this.busy.set(true);
    try {
      const letter = await this.lettersService.createChangeNotice(e.id);
      this.toast.success(`Сформовано лист вих. № ${letter.number}`);
      await this.router.navigate(['/letters', letter.id]);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async skipChange(changeId: string) {
    try {
      await this.employeesService.updateChange(changeId, { skipped: true });
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    }
  }

  // notices sent before the system: number and date as on paper, no document
  protected readonly externalTypes = EXTERNAL_NOTICE_TYPES;
  protected readonly externalOpen = signal(false);
  protected readonly externalModel = signal<ExternalNoticeForm>({ ...EMPTY_EXTERNAL_NOTICE });
  protected readonly externalForm = form(this.externalModel, (p) => {
    required(p.number, { message: 'Вкажіть вихідний номер листа' });
    maxLength(p.number, 50, { message: 'Не більше 50 символів' });
    required(p.date, { message: 'Вкажіть дату листа' });
    validate(p.date, ({ value }) =>
      value() && value() > todayIso()
        ? { kind: 'future', message: 'Дата ще не настала' }
        : undefined,
    );
    maxLength(p.description, 1000, { message: 'Не більше 1000 символів' });
  });
  protected readonly tckOptions = computed(() => this.dict.activeTcks().map(tckOption));
  /** Pending changes this old notice already reported — they leave the queue. */
  protected readonly coveredChanges = signal<ReadonlySet<string>>(new Set());

  /**
   * The window «№ і дата повідомлення»: for a row of hiring / transfer / dismissal — with its type, date,
   * position and the queued change already filled in; without a row — any old notice.
   */
  protected openExternal(row?: StaffNoticeRow) {
    const e = this.e();
    const about =
      row?.type === 'HIRE'
        ? `про прийняття на посаду ${row.detail.split(' · ').at(-1) ?? ''}`.trim()
        : row?.type === 'POSITION'
          ? `про переведення на посаду ${row.detail.split(' · ').at(-1) ?? ''}`.trim()
          : row?.type === 'DISMISSAL'
            ? 'про звільнення з роботи'
            : '';
    this.externalModel.set({
      ...EMPTY_EXTERNAL_NOTICE,
      changeType: row?.type ?? 'HIRE',
      tckId: e?.tckId ?? '',
      effectiveDate: row ? (row.date ?? '') : (e?.hireDate ?? ''),
      description: about,
    });
    this.externalForm().reset();
    this.coveredChanges.set(new Set(row?.pendingId ? [row.pendingId] : []));
    this.externalTitle.set(
      row ? `${row.title}: № і дата повідомлення до ТЦК` : 'Повідомлення, надіслане поза системою',
    );
    this.externalOpen.set(true);
  }

  protected readonly externalTitle = signal('');

  /**
   * A click on the dim background closes the window. A method, not an expression: an expression that gives
   * «false» would make Angular cancel the click — and with it the submit of the form inside.
   */
  protected closeOnBackdrop(event: MouseEvent) {
    if (event.target === event.currentTarget) this.externalOpen.set(false);
  }

  protected setExternalType(type: string) {
    const e = this.e();
    const changeType = type as ExternalNoticeForm['changeType'];
    this.externalModel.update((m) => ({
      ...m,
      changeType,
      effectiveDate:
        changeType === 'HIRE'
          ? (e?.hireDate ?? m.effectiveDate)
          : changeType === 'DISMISSAL'
            ? (e?.dismissalDate ?? m.effectiveDate)
            : changeType === 'POSITION'
              ? (e?.positionSince ?? m.effectiveDate)
              : m.effectiveDate,
    }));
  }

  protected toggleCovered(id: string) {
    this.coveredChanges.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected async saveExternal(event: Event) {
    event.preventDefault();
    const e = this.e();
    if (!e) return;
    await submit(this.externalForm, async () => {
      try {
        const m = this.externalModel();
        const letter = await this.lettersService.createExternalNotice({
          employeeId: e.id,
          number: m.number.trim(),
          date: m.date,
          changeType: m.changeType,
          effectiveDate: m.effectiveDate || undefined,
          tckId: m.tckId || undefined,
          description: m.description.trim() || undefined,
          changeIds: [...this.coveredChanges()],
        });
        this.externalOpen.set(false);
        this.toast.success(`Внесено повідомлення вих. № ${letter.number}`);
        await this.refresh();
        return undefined;
      } catch (err) {
        return formSubmitErrors(err, this.externalForm, (message) => this.toast.error(message));
      }
    });
  }

  /** Downloads the text of a notice (Annex 4); the server's error is shown, not saved. */
  private noticeDocx(n: EmployeeNotice, label: string): MenuAction {
    const url = this.lettersService.noticeDocxUrl(n.id);
    const busy = this.files.busy() === url;
    return {
      label,
      icon: 'fileText',
      hint: busy ? 'Завантажується…' : 'Додаток 4',
      disabled: busy,
      run: () => this.files.download(url, 'povidomlennia.docx'),
    };
  }

  /** The menu of a hiring / transfer / dismissal row: the texts of its notices and entering one. */
  protected staffNoticeActions(r: StaffNoticeRow): MenuAction[] {
    const own = r.notices.filter((n) => !n.letter.external);
    const actions = own.map((n) =>
      this.noticeDocx(
        n,
        own.length > 1
          ? `Текст повідомлення № ${n.letter.number} .docx`
          : 'Текст повідомлення .docx',
      ),
    );
    if (this.auth.canEdit())
      actions.push({
        label: r.notices.length ? 'Внести ще одне' : 'Внести № і дату',
        icon: 'edit',
        hint: 'Надіслане поза системою — номер і дата як на папері',
        run: () => this.openExternal(r),
      });
    return actions;
  }

  /** The menu of a stored notice: its text, or deleting one entered by hand. */
  protected noticeActions(n: EmployeeNotice): MenuAction[] {
    if (!n.letter.external) return [this.noticeDocx(n, 'Повідомлення .docx')];
    return this.auth.canEdit()
      ? [
          {
            label: 'Видалити',
            icon: 'trash',
            danger: true,
            hint: 'Внесене вручну — зміни повернуться в чергу',
            run: () => this.removeExternal(n),
          },
        ]
      : [];
  }

  /** A notice entered by mistake: removed, its changes go back to the queue. */
  protected async removeExternal(n: EmployeeNotice) {
    const ok = await this.dialogs.confirm({
      title: `Видалити внесене вручну повідомлення (лист № ${n.letter.number})?`,
      text: 'Його зміни повернуться в чергу повідомлень ТЦК.',
      confirmLabel: 'Видалити повідомлення',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await this.lettersService.remove(n.letter.id);
      this.toast.success('Повідомлення видалено');
      await this.refresh();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    }
  }
}
