import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { tckOption, tckPlaceText } from '../../../shared/utils/tck.utils';
import {
  applyEach,
  disabled,
  form,
  FormField,
  maxLength,
  pattern,
  required,
  type SchemaPath,
  submit,
  validate,
} from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { injectAssignedVehicle } from '../../../shared/utils/vto-vehicle.utils';
import { assignedVehicleText } from '../../../shared/utils/vto.utils';
import { AuthService } from '../../../shared/services/auth.service';
import { PassportDialogComponent } from '../employee-detail/passport-dialog/passport-dialog.component';
import { isoToDisplay } from '../../../shared/utils/date.utils';
import {
  apiPathToFormPath,
  emptyDocument,
  employeeToForm,
  emptyEmployeeForm,
  emptyEducation,
  emptyPosition,
  formToPayload,
  copyEmployeeToForm,
  hasDeferral,
  isSchoolEducation,
  normalizeTime,
  reportableChanges,
  driverMarkChanged,
} from '../../../shared/utils/employee-form.utils';
import {
  changedCount,
  completion,
  sectionKeyFields,
} from '../../../shared/utils/employee-form-sections.utils';
import {
  ALL_DATE_FIELDS,
  FIELD_META,
  FORM_TABS,
  LIST_ITEM_FIELDS,
  ORDER_DOC_NAMES,
  SPOUSES,
} from '../../../shared/constants/employee-form.constants';
import { sensibleDate } from '../../../shared/utils/date.utils';
import { httpResource } from '@angular/common/http';
import type { FamilyRelation } from '../../../shared/interfaces/dictionary.interface';
import type { EmployeeDetails } from '../../../shared/interfaces/employee.interface';
import type { EmployeeNotice, StaffNoticeDraft } from '../../../shared/interfaces/letter.interface';
import { LettersService } from '../../../shared/services/letters.service';
import { UaDatePipe } from '../../../shared/pipes/ua-date.pipe';
import { staffNoticeError, staffNoticeRequest } from '../../../shared/utils/letter.utils';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { EmployeesService } from '../../../shared/services/employees.service';
import {
  apiErrorMessage,
  apiFieldErrors,
  bindApiErrors,
} from '../../../shared/utils/api-error.utils';
import { todayIso } from '../../../shared/utils/date.utils';
import { matchTck } from '../../../shared/utils/tck-match.utils';
import {
  AFTER_BIRTH_DATES,
  MAX_LENGTH,
  MESSAGE,
  NOT_FUTURE_DATES,
  PATTERN,
  rnokppMismatch,
  isElectronicDocType,
  normalizeVos,
} from '../../../shared/validators/employee-rules';
import type { SelectOption } from '../../../shared/interfaces/ui.interface';
import { RANK_COMPOSITION_OPTIONS } from '../../../shared/constants/rank.constants';
import {
  effectiveRank,
  isConscriptCode,
  isCustomRank,
  isOfficerRank,
  rankAgeLimit,
  rankCompositionLabel,
  rankSelectOptions,
  vosForRank,
} from '../../../shared/utils/rank.utils';
import type {
  FormTab,
  DeferralKind,
  EmployeeFormModel,
  FormFieldRef,
  FormListKey,
  FormErrorItem,
} from '../../../shared/interfaces/employee-form.interface';
import type { NotificationStatus } from '../../../shared/interfaces/organization.interface';
import {
  UiButtonComponent,
  UiCheckboxComponent,
  UiDateInputComponent,
  UiFormFieldComponent,
  UiIconButtonComponent,
  UiIconComponent,
  UiPhoneInputComponent,
  UiSelectComponent,
  UiSuggestInputComponent,
  UiTimeInputComponent,
  UiToastService,
} from '@mr/ui';

@Component({
  selector: 'app-employee-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiSuggestInputComponent,
    UiTimeInputComponent,
    FormField,
    UiFormFieldComponent,
    RouterLink,
    UiIconComponent,
    UiDateInputComponent,
    UiSelectComponent,
    UiPhoneInputComponent,
    UaDatePipe,
    UiButtonComponent,
    UiIconButtonComponent,
    PassportDialogComponent,
    UiCheckboxComponent,
  ],
  templateUrl: './employee-form.component.html',
})
export class EmployeeFormComponent {
  private readonly employeesService = inject(EmployeesService);
  private readonly router = inject(Router);
  private readonly toast = inject(UiToastService);
  private readonly injector = inject(Injector);
  private readonly lettersService = inject(LettersService);
  protected readonly dict = inject(DictionariesService);
  protected readonly auth = inject(AuthService);

  /** :id from the route; undefined for /employees/new. */
  readonly id = input<string>();

  protected readonly tabs = FORM_TABS;
  protected readonly tab = signal<FormTab>('personal');
  protected readonly saveError = signal('');
  /** Server errors that could not be bound to a specific field. */
  protected readonly serverErrors = signal<string[]>([]);
  protected readonly submitAttempted = signal(false);
  private readonly today = todayIso();

  /** For editing — data from employeeDetailsResolver; absent for a new employee. */
  readonly employee = input<EmployeeDetails>();
  /** For editing — the notices already sent to the TCK about this employee (employeeNoticesResolver). */
  readonly notices = input<EmployeeNotice[]>([]);

  /**
   * «№ і дата повідомлення до ТЦК» of the hiring and of the dismissal. When a notice is already there it is
   * shown as it is (changed on its own page); otherwise the typed one is saved as a notice sent outside the system.
   */
  protected readonly hireNotices = computed(() =>
    (this.notices() ?? []).filter((n) => n.changeType === 'HIRE'),
  );
  protected readonly dismissalNotices = computed(() =>
    (this.notices() ?? []).filter((n) => n.changeType === 'DISMISSAL'),
  );
  protected readonly hireNotice = signal<StaffNoticeDraft>({ number: '', date: '' });
  protected readonly dismissalNotice = signal<StaffNoticeDraft>({ number: '', date: '' });
  protected readonly hireNoticeError = computed(() =>
    this.submitAttempted() ? staffNoticeError(this.hireNotice()) : '',
  );
  protected readonly dismissalNoticeError = computed(() =>
    this.submitAttempted() && this.model().dismissalDate
      ? staffNoticeError(this.dismissalNotice())
      : '',
  );

  protected setNotice(type: 'HIRE' | 'DISMISSAL', key: keyof StaffNoticeDraft, value: string) {
    const target = type === 'HIRE' ? this.hireNotice : this.dismissalNotice;
    target.update((n) => ({ ...n, [key]: value }));
  }
  protected readonly isEdit = computed(() => !!this.id());

  /** The loaded card; replaced after «Новий паспорт» so that the passport is not reported a second time. */
  protected readonly card = linkedSignal(() => this.employee());
  /** Original state (to detect changes) and the edited model — both derived from the loaded employee. */
  private readonly original = computed(() => {
    const e = this.card();
    return e ? employeeToForm(e, this.today) : null;
  });

  /** «Закріплений транспорт» (only for a saved card of a legal entity); loaded silently in the background. */
  protected readonly assignedVehicle = injectAssignedVehicle(() => {
    const employeeId = this.id();
    const entityId = this.card()?.legalEntityId;
    return employeeId && entityId ? { entityId, employeeId } : undefined;
  });
  protected readonly vehicleText = assignedVehicleText;

  /** The personnel number, the RNOKPP and the date of birth are not edited once the card exists. */
  protected readonly identityUnlocked = signal(false);
  protected readonly identityLocked = computed(() => this.isEdit() && !this.identityUnlocked());
  protected readonly identityHint = computed(() =>
    this.identityLocked()
      ? this.auth.isAdmin()
        ? 'Не змінюється — виправити помилку можна кнопкою «Виправити»'
        : 'Не змінюється після створення картки'
      : '',
  );
  /** A passport in the card is replaced by «Новий паспорт»: the old one stays in the history, the TCK is told. */
  protected readonly passportLocked = computed(
    () => this.isEdit() && !!this.card()?.passportNumber,
  );
  protected readonly passportDialog = signal(false);

  /** «наказ № 15-к від 30.10.2026» of the hiring — shown in the first position. */
  protected readonly hireOrderText = computed(() => {
    const m = this.model();
    if (!m.hireOrderNumber && !m.hireOrderDate) return '';
    return [
      m.hireOrderDocName || 'наказ',
      m.hireOrderNumber ? `№ ${m.hireOrderNumber}` : '',
      m.hireOrderDate ? `від ${isoToDisplay(m.hireOrderDate)}` : '',
    ]
      .filter(Boolean)
      .join(' ');
  });

  /** The new passport is saved by its own window — the card and the form take it, the other edits stay. */
  protected async passportSaved() {
    this.passportDialog.set(false);
    const id = this.id();
    if (!id) return;
    const edited = this.model();
    const fresh = await firstValueFrom(this.employeesService.details(id));
    this.card.set(fresh);
    const passport = employeeToForm(fresh, this.today);
    this.model.set({
      ...edited,
      passportType: passport.passportType,
      passportSeries: passport.passportSeries,
      passportNumber: passport.passportNumber,
      passportIssuedAt: passport.passportIssuedAt,
      passportIssuedBy: passport.passportIssuedBy,
    });
  }
  /** «Копіювати»: the card the new one is prefilled from (employeeCopyResolver). */
  readonly source = input<EmployeeDetails | null>(null);
  protected readonly model = linkedSignal<EmployeeFormModel>(() => {
    const source = this.source();
    if (this.original()) return this.original()!;
    const fresh = source ? copyEmployeeToForm(source, this.today) : emptyEmployeeForm(this.today);
    // a new card of the only legal entity belongs to it; with several the user chooses
    const entities = this.dict.legalEntities();
    if (!fresh.legalEntityId && entities.length === 1) fresh.legalEntityId = entities[0].id;
    return fresh;
  });

  protected readonly changedLabels = computed(() =>
    reportableChanges(this.original(), this.model()),
  );
  /** «Водій» changed: the date it takes effect is asked (without a notice to the TCK). */
  protected readonly driverChanged = computed(() =>
    driverMarkChanged(this.original(), this.model()),
  );
  /** «Зміни діють з» is asked and sent: a change reported to the TCK, or the «Водій» mark. */
  protected readonly asksEffectiveDate = computed(
    () => this.changedLabels().length > 0 || this.driverChanged(),
  );

  protected readonly rank = computed(() => {
    const code = this.model().rankCode;
    return code === '' ? undefined : this.dict.rank(Number(code));
  });
  /** Officer by the rank's definition: an old title by its equivalent, «Інше звання» by the chosen composition. */
  protected readonly isOfficer = computed(() =>
    isOfficerRank(this.dict.ranks(), this.model().rankCode, this.model().rankCustomComposition),
  );
  protected readonly isConscript = computed(() => isConscriptCode(this.model().rankCode));
  /** «Інше звання…»: the title and the composition are typed below the list. */
  protected readonly isCustomRank = computed(() => isCustomRank(this.model().rankCode));
  /** The composition under the rank field — for an old title with its current equivalent. */
  protected readonly rankHint = computed(() => {
    const m = this.model();
    const ranks = this.dict.ranks();
    const label = rankCompositionLabel(
      ranks,
      m.rankCode,
      m.rankCustomComposition,
      this.compositionOptions(),
    );
    if (this.isCustomRank()) return label || 'Впишіть звання і оберіть склад нижче';
    const rank = this.rank();
    if (!rank?.legacy) return label;
    const now = effectiveRank(ranks, rank.code);
    return now ? `${label}; тепер — ${m.navy ? now.navy : now.army}` : label;
  });
  /** The age limit of the rank (an old title — of its equivalent, «Інше звання» — of its composition). */
  protected readonly ageLimit = computed(() =>
    rankAgeLimit(this.dict.ranks(), this.model().rankCode, this.model().rankCustomComposition),
  );
  protected readonly compositionOptions = computed<SelectOption[]>(
    () => this.dict.dictionaries()?.rankCompositions ?? RANK_COMPOSITION_OPTIONS,
  );
  protected readonly isReservist = computed(() => !!this.model().reserveTeamNumber.trim());
  /** ВЛК dates are kept for employees with a deferral (not for reserved ones). */
  protected readonly withDeferral = computed(() => hasDeferral(this.model()));
  /** The ВЛК block is also shown when a ВЛК date was filled in earlier, so it is not hidden. */
  protected readonly showVlk = computed(() => this.withDeferral() || !!this.model().fitnessDate);
  protected readonly isIdCard = computed(() => this.model().passportType === 'ID_CARD');
  /** VOS depends on the rank: 6 characters for officers, 3 for the others, none for conscripts. */
  protected readonly vosHint = computed(() =>
    !this.rank()
      ? 'Спершу оберіть звання'
      : this.isConscript()
        ? 'Для призовників не заповнюється'
        : this.isOfficer()
          ? '6 цифр, напр. 021101 або 021101А'
          : this.vosCutTo()
            ? `Збережеться як «${this.vosCutTo()}»: для рядового, сержантського і старшинського складу — лише перші 3 цифри`
            : '3 цифри, напр. 100 або 837',
  );
  /** The VOS of a soldier / sergeant typed longer than 3 characters — what will be saved; '' — nothing is cut. */
  protected readonly vosCutTo = computed(() => {
    const m = this.model();
    if (!m.vos.trim() || this.isConscript()) return '';
    const cut = vosForRank(m.vos, this.dict.ranks(), m.rankCode, m.rankCustomComposition);
    return cut !== normalizeVos(m.vos) ? cut : '';
  });
  /** Rank-and-file, sergeants, petty officers — «категорія обліку»; officers — «розряд». */
  protected readonly categoryLabel = computed(() =>
    this.isOfficer() ? 'Розряд' : 'Категорія обліку',
  );
  protected readonly orderDocNames = ORDER_DOC_NAMES;

  /** Term of general mobilization (from the presidential decrees) — for deferrals «до завершення мобілізації». */
  /**
   * TCK from «Ким виданий» of a military document: filled in automatically when that TCK is in the directory
   * and the field is still empty; when it is not found, the field stays empty. Acts only when «Ким виданий»
   * changes (or on opening the card), so a TCK cleared by hand is not put back.
   */
  protected readonly tckAutoFilled = signal(false);
  private lastIssuedBy: string | null = null;
  private readonly autoTck = effect(() => {
    const issuedBy = this.model().militaryDocuments.map((d) => d.issuedBy.trim());
    const tcks = this.dict.activeTcks();
    const key = issuedBy.join('\n');
    if (!tcks.length || key === this.lastIssuedBy) return;
    this.lastIssuedBy = key;
    untracked(() => {
      if (this.model().tckId) return;
      for (const text of issuedBy) {
        const id = matchTck(text, tcks);
        if (id) {
          this.model.update((m) => ({ ...m, tckId: id }));
          this.tckAutoFilled.set(true);
          return;
        }
      }
    });
  });

  /** Men are on military registration by default: choosing «чоловіча» in a new card ticks the box. */
  private lastGender: string | null = null;
  private readonly menRegistered = effect(() => {
    const gender = this.model().gender;
    if (gender === this.lastGender) return;
    const first = this.lastGender === null;
    this.lastGender = gender;
    if (first || this.isEdit() || gender !== 'M') return;
    untracked(() => this.model.update((m) => ({ ...m, militaryRegistered: true })));
  });

  /** Choosing an electronic document type clears its series and number (they are locked). */
  private lastDocTypes: string | null = null;
  private readonly electronicDocs = effect(() => {
    const types = this.model().militaryDocuments.map((d) => d.type);
    const key = types.join('\n');
    const first = this.lastDocTypes === null;
    if (key === this.lastDocTypes) return;
    this.lastDocTypes = key;
    if (first) return;
    untracked(() => {
      const docs = this.model().militaryDocuments;
      if (!docs.some((d) => isElectronicDocType(d.type) && (d.number || d.series))) return;
      this.model.update((m) => ({
        ...m,
        militaryDocuments: m.militaryDocuments.map((d) =>
          isElectronicDocType(d.type) ? { ...d, number: '', series: '' } : d,
        ),
      }));
    });
  });

  protected readonly mobilization = httpResource<NotificationStatus>(
    () => 'api/notifications/status',
  );

  /** «Чинні звання» (0…22) and «Старі звання (з документів)» with «Інше звання…» last. */
  protected readonly rankOptions = computed<SelectOption[]>(() =>
    rankSelectOptions(this.dict.ranks(), this.model().navy),
  );
  /** «Ким виданий» of a military document: the TCK of the directory (by name, town or district) or own text. */
  protected readonly tckSuggestions = computed<SelectOption[]>(() =>
    this.dict.activeTcks().map((t) => ({ value: t.id, label: t.name, hint: tckPlaceText(t) })),
  );
  protected readonly tckOptions = computed<SelectOption[]>(() =>
    this.dict.activeTcks().map(tckOption),
  );
  protected readonly docTypeOptions = computed<SelectOption[]>(() =>
    (this.dict.dictionaries()?.militaryDocumentTypes ?? []).map((t) => ({ value: t, label: t })),
  );
  protected readonly fitnessOptions = computed<SelectOption[]>(() =>
    (this.dict.dictionaries()?.fitnessStatuses ?? []).map((t) => ({ value: t, label: t })),
  );
  protected readonly educationOptions = computed<SelectOption[]>(() =>
    (this.dict.dictionaries()?.educationLevels ?? []).map((t) => ({ value: t, label: t })),
  );
  protected readonly maritalOptions = computed<SelectOption[]>(() =>
    (this.dict.dictionaries()?.maritalStatuses ?? []).map((m) => ({
      value: m.value,
      label: this.model().gender === 'F' ? m.labelF : m.labelM,
    })),
  );
  protected readonly genderOptions: SelectOption[] = [
    { value: 'M', label: 'чоловіча' },
    { value: 'F', label: 'жіноча' },
  ];
  protected readonly passportTypeOptions: SelectOption[] = [
    { value: 'ID_CARD', label: 'ID-картка' },
    { value: 'BOOK', label: 'Паспорт-книжечка' },
  ];
  /** Preliminary calculation of category and group — the same logic as on the server. */
  protected readonly preview = computed(() => {
    const m = this.model();
    if (!m.militaryRegistered) return { category: 'Не перебуває на обліку', group: '—' };
    if (m.gender === 'M' && m.rankCode === '')
      return { category: 'Оберіть звання або «призовник»', group: '—' };
    const reservist = this.isReservist();
    const category = reservist
      ? 'Резервіст'
      : this.isConscript()
        ? 'Призовник'
        : 'Військовозобов’язаний';
    // conscripts — group 4 regardless of gender (women conscripts are counted with all conscripts)
    const section = this.isConscript()
      ? 'CONSCRIPTS'
      : m.gender === 'F'
        ? 'WOMEN'
        : this.isOfficer()
          ? 'OFFICERS'
          : 'SOLDIERS';
    const title =
      this.dict.dictionaries()?.listSections?.find((s) => s.value === section)?.label ?? section;
    return { category, group: `Списки ${title}` };
  });

  protected readonly rnokppHint = computed(() => {
    const m = this.model();
    return rnokppMismatch(m.rnokpp, m.birthDate, m.gender);
  });

  protected readonly f = form(this.model, (p) => {
    const at = (key: string) => (p as unknown as Record<string, SchemaPath<string>>)[key];
    type ValueOf = { valueOf: <T>(path: SchemaPath<T>) => T };
    // officer by the rank's definition (an old title — by its equivalent, «Інше звання» — by its composition)
    const officer = ({ valueOf }: ValueOf) =>
      isOfficerRank(this.dict.ranks(), valueOf(p.rankCode), valueOf(p.rankCustomComposition));
    const isRankWithVos = (rank: string) => rank !== '' && !isConscriptCode(rank);
    const isConscriptRank = (rank: string) => isConscriptCode(rank);
    const customRank = ({ valueOf }: ValueOf) => isCustomRank(valueOf(p.rankCode));

    // lengths match the DB columns (the input will not accept more)
    const modelKeys = new Set(Object.keys(emptyEmployeeForm(this.today)));
    for (const [key, max] of Object.entries(MAX_LENGTH)) {
      if (modelKeys.has(key)) maxLength(at(key), max, { message: MESSAGE.tooLong(max) });
    }

    required(p.lastName, { message: 'Вкажіть прізвище' });
    required(p.firstName, { message: 'Вкажіть ім’я' });
    // a locked field (an existing card) is not asked for — it is corrected by «Виправити»
    required(p.birthDate, {
      message: 'Вкажіть дату народження',
      when: () => !this.identityLocked(),
    });
    required(p.rnokpp, { message: 'Вкажіть РНОКПП', when: () => !this.identityLocked() });
    required(p.personnelNumber, {
      message: 'Вкажіть табельний номер',
      when: () => !this.identityLocked(),
    });
    required(p.registeredAddress, { message: 'Вкажіть адресу місця проживання' });
    pattern(p.lastName, PATTERN.name, { message: MESSAGE.name });
    pattern(p.firstName, PATTERN.name, { message: MESSAGE.name });
    pattern(p.middleName, PATTERN.name, { message: MESSAGE.name });
    pattern(p.rnokpp, PATTERN.rnokpp, { message: MESSAGE.rnokpp });
    pattern(p.phone, PATTERN.phoneE164, { message: MESSAGE.phoneE164 });
    required(p.legalEntityId, {
      message: 'Оберіть юридичну особу',
      when: () => this.dict.severalLegalEntities(),
    });
    pattern(p.email, PATTERN.email, { message: MESSAGE.email });

    // identity: kept once the card exists
    disabled(p.birthDate, () => this.identityLocked());
    disabled(p.rnokpp, () => this.identityLocked());
    disabled(p.personnelNumber, () => this.identityLocked());
    // a passport in the card is replaced only by «Новий паспорт»
    disabled(p.passportType, () => this.passportLocked());
    disabled(p.passportSeries, () => this.passportLocked());
    disabled(p.passportNumber, () => this.passportLocked());
    disabled(p.passportIssuedAt, () => this.passportLocked());
    disabled(p.passportIssuedBy, () => this.passportLocked());

    // passport: rules depend on the document type
    disabled(p.passportSeries, ({ valueOf }) =>
      valueOf(p.passportType) === 'ID_CARD' ? 'У ID-картки серії немає' : false,
    );
    pattern(p.passportSeries, PATTERN.passportBookSeries, {
      message: MESSAGE.passportBookSeries,
      when: ({ valueOf }) => valueOf(p.passportType) === 'BOOK',
    });
    // the series is asked for a passport book only (an ID card has none)
    required(p.passportSeries, {
      message: 'Вкажіть серію паспорта-книжечки',
      when: ({ valueOf }) => !this.passportLocked() && valueOf(p.passportType) === 'BOOK',
    });
    required(p.passportNumber, {
      message: 'Вкажіть номер паспорта',
      when: () => !this.passportLocked(),
    });
    required(p.passportIssuedAt, {
      message: 'Вкажіть дату видачі',
      when: () => !this.passportLocked(),
    });
    required(p.passportIssuedBy, {
      message: 'Вкажіть, ким виданий',
      when: () => !this.passportLocked(),
    });
    pattern(p.passportNumber, PATTERN.idCardNumber, {
      message: MESSAGE.idCardNumber,
      when: ({ valueOf }) => valueOf(p.passportType) === 'ID_CARD',
    });
    pattern(p.passportNumber, PATTERN.passportBookNumber, {
      message: MESSAGE.passportBookNumber,
      when: ({ valueOf }) => valueOf(p.passportType) === 'BOOK',
    });
    pattern(p.passportIssuedBy, PATTERN.idCardIssuer, {
      message: MESSAGE.idCardIssuer,
      when: ({ valueOf }) => valueOf(p.passportType) === 'ID_CARD',
    });

    pattern(p.foreignPassportSeries, PATTERN.foreignSeries, { message: MESSAGE.foreignSeries });
    pattern(p.foreignPassportNumber, PATTERN.foreignNumber, { message: MESSAGE.foreignNumber });
    required(p.foreignPassportSeries, {
      message: 'Вкажіть серію',
      when: ({ valueOf }) => !!valueOf(p.foreignPassportNumber),
    });
    required(p.foreignPassportNumber, {
      message: 'Вкажіть номер',
      when: ({ valueOf }) => !!valueOf(p.foreignPassportSeries),
    });
    validate(p.foreignPassportValidUntil, ({ value, valueOf }) => {
      const issued = valueOf(p.foreignPassportIssuedAt);
      return value() && issued && value() <= issued
        ? { kind: 'order', message: 'Має бути пізніше дати видачі' }
        : undefined;
    });

    applyEach(p.positions, (pos) => {
      required(pos.position, { message: 'Вкажіть посаду' });
      maxLength(pos.position, MAX_LENGTH.position, {
        message: MESSAGE.tooLong(MAX_LENGTH.position),
      });
      maxLength(pos.department, MAX_LENGTH.department, {
        message: MESSAGE.tooLong(MAX_LENGTH.department),
      });
      maxLength(pos.orderDocName, MAX_LENGTH.orderDocName, {
        message: MESSAGE.tooLong(MAX_LENGTH.orderDocName),
      });
      maxLength(pos.orderNumber, MAX_LENGTH.orderNumber, {
        message: MESSAGE.tooLong(MAX_LENGTH.orderNumber),
      });
      for (const d of [pos.since, pos.orderDate]) {
        validate(d, ({ value }) =>
          sensibleDate(value()) ? undefined : { kind: 'date', message: MESSAGE.invalidDate },
        );
      }
      validate(pos.since, ({ value }) => {
        const hire = this.model().hireDate;
        return value() && hire && value() < hire
          ? { kind: 'order', message: 'Раніше за дату прийняття' }
          : undefined;
      });
    });
    validate(p.dismissalDate, ({ value, valueOf }) => {
      const hire = valueOf(p.hireDate);
      return value() && hire && value() < hire
        ? { kind: 'order', message: 'Раніше за дату прийняття' }
        : undefined;
    });
    required(p.dismissalOrderNumber, {
      message: 'Вкажіть номер документа про звільнення',
      when: ({ valueOf }) => !!valueOf(p.dismissalDate) && !!valueOf(p.dismissalOrderDate),
    });

    pattern(p.vos, PATTERN.vosOfficer, {
      message: MESSAGE.vosOfficer,
      when: officer,
    });
    // a longer VOS of a soldier / sergeant is accepted and kept as its first 3 characters (see vosHint)
    pattern(p.vos, PATTERN.vosOther, {
      message: MESSAGE.vosOther,
      when: (ctx) => isRankWithVos(ctx.valueOf(p.rankCode)) && !officer(ctx),
    });
    // «Інше звання»: the title as in the document and its composition
    required(p.rankCustom, { message: 'Вкажіть звання, як у документі', when: customRank });
    required(p.rankCustomComposition, { message: 'Оберіть склад', when: customRank });
    pattern(p.accountingCategory, PATTERN.accountingCategory, {
      message: MESSAGE.accountingCategory,
    });
    pattern(p.registryNumber, PATTERN.registryNumber, { message: MESSAGE.registryNumber });
    // VOS follows the rank: not before the rank is chosen, not for conscripts
    disabled(p.vos, ({ valueOf }) =>
      valueOf(p.rankCode) === ''
        ? 'Спершу оберіть звання'
        : isConscriptRank(valueOf(p.rankCode))
          ? 'Для призовників не заповнюється'
          : false,
    );
    disabled(p.trainingProfile, (ctx) => (officer(ctx) ? false : 'Лише для офіцерів'));
    applyEach(p.militaryDocuments, (doc) => {
      for (const f of [doc.series, doc.number]) {
        disabled(f, ({ valueOf }) =>
          isElectronicDocType(valueOf(doc.type))
            ? 'Електронний документ не має серії й номера'
            : false,
        );
      }
      maxLength(doc.type, MAX_LENGTH.docType, { message: MESSAGE.tooLong(MAX_LENGTH.docType) });
      maxLength(doc.series, MAX_LENGTH.docSeries, {
        message: MESSAGE.tooLong(MAX_LENGTH.docSeries),
      });
      maxLength(doc.number, MAX_LENGTH.docNumber, {
        message: MESSAGE.tooLong(MAX_LENGTH.docNumber),
      });
      maxLength(doc.issuedBy, MAX_LENGTH.docIssuedBy, {
        message: MESSAGE.tooLong(MAX_LENGTH.docIssuedBy),
      });
      pattern(doc.series, PATTERN.docSeries, { message: MESSAGE.docSeries });
      pattern(doc.number, PATTERN.docNumber, { message: MESSAGE.docNumber });
      validate(doc.generatedTime, ({ value }) =>
        value() && !PATTERN.docGeneratedTime.test(normalizeTime(value()))
          ? { kind: 'time', message: MESSAGE.docGeneratedTime }
          : undefined,
      );
      required(doc.type, {
        message: 'Оберіть тип документа',
        when: ({ valueOf }) =>
          valueOf(p.militaryRegistered) || !!valueOf(doc.number) || !!valueOf(doc.series),
      });
      // on the military register: a paper document — number, date, issuer; an electronic one — its date
      const paperDoc = ({ valueOf }: { valueOf: <T>(path: SchemaPath<T>) => T }) =>
        valueOf(p.militaryRegistered) && !isElectronicDocType(valueOf(doc.type));
      required(doc.number, { message: 'Вкажіть номер документа', when: paperDoc });
      required(doc.issuedAt, { message: 'Вкажіть дату видачі', when: paperDoc });
      required(doc.issuedBy, { message: 'Вкажіть, ким виданий', when: paperDoc });
      required(doc.generatedDate, {
        message: 'Вкажіть дату формування',
        when: ({ valueOf }) =>
          valueOf(p.militaryRegistered) && isElectronicDocType(valueOf(doc.type)),
      });
      for (const d of [doc.issuedAt, doc.generatedDate]) {
        validate(d, ({ value }) => {
          if (!sensibleDate(value())) return { kind: 'date', message: MESSAGE.invalidDate };
          return value() && value() > this.today
            ? { kind: 'future', message: MESSAGE.futureDate }
            : undefined;
        });
      }
    });
    // on the military register: the data the notice to the TCK is made of
    const registered = ({ valueOf }: { valueOf: <T>(path: SchemaPath<T>) => T }) =>
      valueOf(p.militaryRegistered);
    required(p.rankCode, { message: 'Оберіть військове звання', when: registered });
    required(p.registryNumber, { message: 'Вкажіть номер у реєстрі «Оберіг»', when: registered });
    required(p.tckId, {
      message: 'Оберіть ТЦК — без нього не сформується повідомлення',
      when: registered,
    });
    required(p.tckRegisteredAt, { message: 'Вкажіть дату взяття на облік', when: registered });
    // fitness itself is optional; once it is chosen (where the form shows it — not for officers and
    // conscripts), the column / item of the order it rests on is asked
    const withFitness = (ctx: ValueOf) =>
      ctx.valueOf(p.militaryRegistered) &&
      !officer(ctx) &&
      !isConscriptRank(ctx.valueOf(p.rankCode)) &&
      !!ctx.valueOf(p.fitness);
    required(p.fitnessBasis, { message: 'Вкажіть графу, пункт наказу', when: withFitness });
    // service in the reserve: the number of the team and the mobilization order go together
    required(p.reserveTeamNumber, {
      message: 'Вкажіть № команди',
      when: ({ valueOf }) => !!valueOf(p.mobilizationOrderDate),
    });
    required(p.mobilizationOrderDate, {
      message: 'Вкажіть дату мобілізаційного розпорядження',
      when: ({ valueOf }) => !!valueOf(p.reserveTeamNumber).trim(),
    });
    // same rules as applyReservation() on the backend: for another legal entity everything is optional
    pattern(p.reservedByEdrpou, PATTERN.edrpou, { message: MESSAGE.edrpou });
    required(p.reservationUntil, {
      message: 'Вкажіть строк бронювання',
      when: ({ valueOf }) =>
        valueOf(p.reserved) &&
        valueOf(p.reservedBy) !== 'OTHER' &&
        !isConscriptRank(valueOf(p.rankCode)),
    });
    // deferral: blocked for a reserved employee; one kind only
    const reservedMsg = 'Працівник заброньований — відстрочка не застосовується';
    disabled(p.deferralConscriptionBasis, ({ valueOf }) =>
      valueOf(p.reserved) ? reservedMsg : false,
    );
    disabled(p.deferralMobilizationBasis, ({ valueOf }) =>
      valueOf(p.reserved) ? reservedMsg : false,
    );
    disabled(p.deferralUntil, ({ valueOf }) =>
      valueOf(p.reserved)
        ? reservedMsg
        : valueOf(p.deferralKind) === 'MOBILIZATION' && valueOf(p.deferralUntilMobilizationEnd)
          ? 'До завершення мобілізації'
          : false,
    );
    required(p.deferralConscriptionBasis, {
      message: 'Вкажіть підставу відстрочки',
      when: ({ valueOf }) => !valueOf(p.reserved) && valueOf(p.deferralKind) === 'CONSCRIPTION',
    });
    required(p.deferralMobilizationBasis, {
      message: 'Вкажіть підставу відстрочки',
      when: ({ valueOf }) => !valueOf(p.reserved) && valueOf(p.deferralKind) === 'MOBILIZATION',
    });
    required(p.deferralUntil, {
      message: 'Вкажіть, до якої дати відстрочка',
      when: ({ valueOf }) =>
        !valueOf(p.reserved) &&
        (valueOf(p.deferralKind) === 'CONSCRIPTION' ||
          (valueOf(p.deferralKind) === 'MOBILIZATION' && !valueOf(p.deferralUntilMobilizationEnd))),
    });
    validate(p.demobilizedAt, ({ value, valueOf }) => {
      const mob = valueOf(p.mobilizedAt);
      return value() && mob && value() < mob
        ? { kind: 'order', message: 'Раніше за дату мобілізації' }
        : undefined;
    });

    // dates: valid year, not in the future, not before birth
    for (const key of ALL_DATE_FIELDS) {
      validate(at(key), ({ value }) =>
        sensibleDate(value()) ? undefined : { kind: 'date', message: MESSAGE.invalidDate },
      );
    }
    // education dates are checked per entry of the list (below)
    for (const key of NOT_FUTURE_DATES.filter((k) => k !== 'educationDocumentDate')) {
      validate(at(key), ({ value }) =>
        value() && value() > this.today
          ? { kind: 'future', message: MESSAGE.futureDate }
          : undefined,
      );
    }
    for (const key of AFTER_BIRTH_DATES.filter((k) => k !== 'educationDocumentDate')) {
      validate(at(key), ({ value, valueOf }) => {
        const birth = valueOf(p.birthDate);
        return value() && birth && value() < birth
          ? { kind: 'beforeBirth', message: MESSAGE.beforeBirth }
          : undefined;
      });
    }

    disabled(p.nextVlkDate, () =>
      this.withDeferral() ? false : 'Лише для працівників з відстрочкою',
    );
    validate(p.nextVlkDate, ({ value, valueOf }) => {
      const passed = valueOf(p.fitnessDate);
      return value() && passed && value() <= passed
        ? { kind: 'order', message: 'Наступна ВЛК має бути пізніше за дату проходження' }
        : undefined;
    });

    required(p.changeEffectiveDate, {
      message: 'Вкажіть дату, з якої діють зміни',
      when: () => this.asksEffectiveDate(),
    });

    applyEach(p.educations, (ed) => {
      maxLength(ed.level, MAX_LENGTH.educationLevel, {
        message: MESSAGE.tooLong(MAX_LENGTH.educationLevel),
      });
      maxLength(ed.institution, MAX_LENGTH.educationInstitution, {
        message: MESSAGE.tooLong(MAX_LENGTH.educationInstitution),
      });
      maxLength(ed.specialty, MAX_LENGTH.educationSpecialty, {
        message: MESSAGE.tooLong(MAX_LENGTH.educationSpecialty),
      });
      maxLength(ed.document, MAX_LENGTH.educationDocument, {
        message: MESSAGE.tooLong(MAX_LENGTH.educationDocument),
      });
      required(ed.level, { message: 'Оберіть рівень освіти' });
      required(ed.institution, { message: 'Вкажіть навчальний заклад' });
      // a school gives no specialty
      required(ed.specialty, {
        message: 'Вкажіть спеціальність',
        when: ({ valueOf }) => !isSchoolEducation(valueOf(ed.level)),
      });
      required(ed.document, { message: 'Вкажіть документ про освіту' });
      required(ed.documentDate, { message: 'Вкажіть дату видачі' });
      validate(ed.documentDate, ({ value, valueOf }) => {
        if (!sensibleDate(value())) return { kind: 'date', message: MESSAGE.invalidDate };
        if (value() && value() > this.today) return { kind: 'future', message: MESSAGE.futureDate };
        const birth = valueOf(p.birthDate);
        return value() && birth && value() < birth
          ? { kind: 'beforeBirth', message: MESSAGE.beforeBirth }
          : undefined;
      });
    });

    applyEach(p.familyMembers, (m) => {
      required(m.lastName, { message: 'Вкажіть прізвище' });
      required(m.firstName, { message: 'Вкажіть ім’я' });
      pattern(m.lastName, PATTERN.name, { message: MESSAGE.name });
      pattern(m.firstName, PATTERN.name, { message: MESSAGE.name });
      pattern(m.middleName, PATTERN.name, { message: MESSAGE.name });
      maxLength(m.lastName, 100, { message: MESSAGE.tooLong(100) });
      maxLength(m.firstName, 100, { message: MESSAGE.tooLong(100) });
      maxLength(m.middleName, 100, { message: MESSAGE.tooLong(100) });
      validate(m.birthDate, ({ value }) => {
        if (!sensibleDate(value())) return { kind: 'date', message: MESSAGE.invalidDate };
        return value() && value() > this.today
          ? { kind: 'future', message: MESSAGE.futureDate }
          : undefined;
      });
    });
    validate(p.familyMembers, ({ value }) =>
      value().filter((m) => SPOUSES.includes(m.relation)).length > 1
        ? { kind: 'spouses', message: 'Чоловік/дружина може бути лише один' }
        : undefined,
    );
  });

  private field(key: string): FormFieldRef | undefined {
    return (this.f as unknown as Record<string, FormFieldRef | undefined>)[key];
  }

  private listField(list: FormListKey, index: number, key: string): FormFieldRef | undefined {
    const item = (this.f[list] as unknown as Record<number, Record<string, FormFieldRef>>)[index];
    return item?.[key];
  }

  private itemField(item: Pick<FormErrorItem, 'key' | 'list' | 'index'>) {
    return item.list === undefined || item.index === undefined
      ? this.field(item.key)
      : this.listField(item.list, item.index, item.key);
  }

  /** All form errors in tab order — for the "what to fix" list. */
  protected readonly errorList = computed<FormErrorItem[]>(() => {
    const items: FormErrorItem[] = [];
    const model = this.model();
    for (const [key, meta] of Object.entries(FIELD_META)) {
      if (!meta) continue;
      const state = this.field(key)?.();
      for (const e of state?.errors() ?? []) {
        items.push({
          key,
          label: meta.label,
          message: e.message ?? 'Некоректне значення',
          tab: meta.tab,
        });
      }
      if (key in LIST_ITEM_FIELDS) {
        const list = key as FormListKey;
        const { item, fields } = LIST_ITEM_FIELDS[list];
        model[list].forEach((_, index) => {
          for (const sub of fields) {
            for (const e of this.listField(list, index, sub)?.().errors() ?? []) {
              items.push({
                key: sub,
                list,
                index,
                label: `${item} ${index + 1}`,
                message: e.message ?? 'Некоректне значення',
                tab: meta.tab,
              });
            }
          }
        });
      }
    }
    return items;
  });

  /** Section menu: errors, filled state, overall completion, unsaved changes. */
  protected readonly sections = computed(() => {
    const keys = sectionKeyFields(this.model());
    const errors = new Map<string, number>();
    for (const item of this.errorList()) {
      if (item.tab === 'sidebar') continue;
      if (this.submitAttempted() || this.itemField(item)?.().touched())
        errors.set(item.tab, (errors.get(item.tab) ?? 0) + 1);
    }
    return FORM_TABS.map((t) => {
      const fields = keys[t.id];
      const missing = fields.filter((v) => !v).length;
      return {
        ...t,
        errors: errors.get(t.id) ?? 0,
        missing,
        complete: fields.length > 0 && missing === 0,
      };
    });
  });
  protected readonly completion = computed(() => completion(this.model()));
  protected readonly currentSectionLabel = computed(
    () => FORM_TABS.find((t) => t.id === this.tab())?.label ?? '',
  );
  /** The changed fields of the card and the typed notices about the hiring and the dismissal. */
  protected readonly unsaved = computed(
    () =>
      changedCount(this.original(), this.model()) +
      (!this.hireNotices().length && this.hireNotice().number.trim() ? 1 : 0) +
      (!this.dismissalNotices().length && this.dismissalNotice().number.trim() ? 1 : 0),
  );
  protected readonly visibleErrors = computed(() =>
    this.sections().reduce((sum, s) => sum + s.errors, 0),
  );
  protected readonly initials = computed(() =>
    `${this.model().lastName.charAt(0)}${this.model().firstName.charAt(0)}`.toUpperCase(),
  );

  protected cancel() {
    const e = this.employee();
    void this.router.navigate(e ? ['/employees', e.id] : ['/employees']);
  }

  /** Red dot on a tab with an error (after a save attempt or touching the field). */
  protected readonly tabErrors = computed(() => {
    const result = Object.fromEntries(FORM_TABS.map((t) => [t.id, false])) as Record<
      FormTab,
      boolean
    >;
    for (const item of this.errorList()) {
      if (item.tab === 'sidebar') continue;
      if (this.submitAttempted() || this.itemField(item)?.().touched()) result[item.tab] = true;
    }
    return result;
  });

  /** Switch to the tab with the field and focus it. */
  protected goTo(item: Pick<FormErrorItem, 'key' | 'tab' | 'list' | 'index'>) {
    if (item.tab !== 'sidebar') this.tab.set(item.tab);
    afterNextRender(
      () => {
        this.itemField(item)?.().focusBoundControl({ preventScroll: false });
        if (typeof document !== 'undefined') {
          (document.activeElement as HTMLElement | null)?.scrollIntoView({
            block: 'center',
            behavior: 'smooth',
          });
        }
      },
      { injector: this.injector },
    );
  }

  private goToFirstError() {
    const first = this.errorList()[0];
    if (first) this.goTo(first);
  }

  protected addFamilyMember(relation: FamilyRelation) {
    this.model.update((m) => ({
      ...m,
      familyMembers: [
        ...m.familyMembers,
        {
          relation,
          lastName: relation === 'HUSBAND' ? '' : m.lastName,
          firstName: '',
          middleName: '',
          birthDate: '',
        },
      ],
    }));
  }

  protected removeFamilyMember(index: number) {
    this.model.update((m) => ({
      ...m,
      familyMembers: m.familyMembers.filter((_, i) => i !== index),
    }));
  }

  protected addDocument() {
    this.model.update((m) => ({
      ...m,
      militaryDocuments: [...m.militaryDocuments, emptyDocument()],
    }));
  }

  protected removeDocument(index: number) {
    this.model.update((m) => ({
      ...m,
      militaryDocuments: m.militaryDocuments.filter((_, i) => i !== index),
    }));
  }

  /** A transfer: a new position from today (the latest entry is the current position). */
  protected addPosition() {
    this.model.update((m) => {
      const last = m.positions.at(-1);
      return {
        ...m,
        positions: [
          ...m.positions,
          { ...emptyPosition(this.today), department: last?.department ?? '' },
        ],
      };
    });
  }

  protected removePosition(index: number) {
    this.model.update((m) => ({ ...m, positions: m.positions.filter((_, i) => i !== index) }));
  }

  protected setDeferralKind(kind: DeferralKind) {
    this.model.update((m) => ({ ...m, deferralKind: kind }));
  }

  protected addEducation() {
    this.model.update((m) => ({ ...m, educations: [...m.educations, emptyEducation()] }));
  }

  protected removeEducation(index: number) {
    this.model.update((m) => ({ ...m, educations: m.educations.filter((_, i) => i !== index) }));
  }

  protected isElectronic(type: string) {
    return isElectronicDocType(type);
  }

  /** A paper military document of an employee on the register: its number, date and issuer are asked. */
  protected paperDocRequired(index: number) {
    const m = this.model();
    return m.militaryRegistered && !isElectronicDocType(m.militaryDocuments[index]?.type ?? '');
  }

  protected isSchoolEducation(level: string) {
    return isSchoolEducation(level);
  }

  protected relationLabel(relation: FamilyRelation) {
    return (
      this.dict.dictionaries()?.familyRelations.find((r) => r.value === relation)?.label ?? relation
    );
  }

  protected async save(event: Event) {
    event.preventDefault();
    this.saveError.set('');
    this.serverErrors.set([]);
    this.submitAttempted.set(true);
    if (this.hireNoticeError() || this.dismissalNoticeError()) {
      this.saveError.set('Не збережено — перевірте номер і дату листа до ТЦК.');
      return;
    }

    const ok = await submit(this.f, async () => {
      try {
        const payload = formToPayload(
          this.model(),
          this.isEdit() && this.asksEffectiveDate(),
          this.dict.ranks(),
        );
        const saved = this.isEdit()
          ? await this.employeesService.update(this.id()!, payload)
          : await this.employeesService.create(payload);
        const recorded = await this.saveStaffNotices(saved);
        const pending = recorded ? 0 : saved.changes.filter((c) => !c.letter && !c.skipped).length;
        this.toast.success(
          recorded
            ? `Збережено. Повідомлень до ТЦК внесено: ${recorded}`
            : pending
              ? `Збережено. У черзі для ТЦК: ${pending}`
              : 'Збережено',
        );
        await this.router.navigate(['/employees', saved.id]);
        return undefined;
      } catch (err) {
        return this.mapServerErrors(err);
      }
    });

    if (!ok) {
      if (!this.saveError()) this.saveError.set('Не збережено — виправте позначені поля.');
      this.goToFirstError();
    }
  }

  /**
   * The typed numbers and dates of the notices about the hiring and the dismissal — recorded after the card,
   * each as a notice sent outside the system (the changes it reported leave the queue). The card is saved
   * already, so a refused notice is only told, the user may add it again from the card.
   */
  private async saveStaffNotices(saved: EmployeeDetails): Promise<number> {
    const requests = [
      this.hireNotices().length ? null : staffNoticeRequest(saved, 'HIRE', this.hireNotice()),
      this.dismissalNotices().length
        ? null
        : staffNoticeRequest(saved, 'DISMISSAL', this.dismissalNotice()),
    ].filter((r) => !!r);
    let recorded = 0;
    for (const request of requests) {
      try {
        await this.lettersService.createExternalNotice(request);
        recorded++;
      } catch (err) {
        this.toast.error(`Повідомлення № ${request.number} не внесено: ${apiErrorMessage(err)}`);
      }
    }
    return recorded;
  }

  /** API validation errors → errors of specific form fields (shown under the field). */
  private mapServerErrors(err: unknown) {
    if (!apiFieldErrors(err).length) {
      this.saveError.set(apiErrorMessage(err));
      return undefined;
    }
    const { fieldErrors, unmatched } = bindApiErrors<never>(err, this.f, apiPathToFormPath);
    this.serverErrors.set(unmatched);
    this.saveError.set('Сервер не прийняв дані — перевірте позначені поля.');
    return fieldErrors;
  }
}
