import type { Provider, WritableSignal } from '@angular/core';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { dictionariesStub } from '../../../testing/fixtures.testing';
import { HttpErrorResponse } from '@angular/common/http';
import { EmployeesService } from '../../../shared/services/employees.service';
import { LettersService } from '../../../shared/services/letters.service';
import { employeeDetails } from '../../../testing/fixtures.testing';
import { renderPage, submitEvent } from '../../../testing/page.testing';
import { EmployeeFormComponent } from './employee-form.component';
import { MESSAGE } from '../../../shared/validators/employee-rules';

type Model = Record<string, unknown> & {
  familyMembers: unknown[];
  militaryDocuments: { type: string; number: string; series: string; issuedBy: string }[];
  positions: { department: string }[];
  educations: unknown[];
};
type State = {
  model: WritableSignal<Model>;
  isEdit: () => boolean;
  changedLabels: () => string[];
  tab: WritableSignal<string>;
  tabErrors: () => Record<string, boolean>;
  errorList: () => { key: string; tab: string }[];
  saveError: () => string;
  save: (e: Event) => Promise<void>;
  cancel: () => void;
  addFamilyMember: (r: string) => void;
  removeFamilyMember: (i: number) => void;
  addDocument: () => void;
  removeDocument: (i: number) => void;
  addPosition: () => void;
  removePosition: (i: number) => void;
  addEducation: () => void;
  removeEducation: (i: number) => void;
  setDeferralKind: (k: string) => void;
  isElectronic: (t: string) => boolean;
  relationLabel: (r: string) => string;
  tckAutoFilled: () => boolean;
  completion: () => unknown;
  sections: () => unknown[];
  preview: () => unknown;
  setNotice: (type: 'HIRE' | 'DISMISSAL', key: 'number' | 'date', value: string) => void;
  hireNoticeError: () => string;
  goTo: (i: { key: string; tab: string }) => void;
  identityLocked: () => boolean;
  passportLocked: () => boolean;
  passportDialog: WritableSignal<boolean>;
  hireOrderText: () => string;
};

/** `vehicles` — the answer of the vehicles request of the card (a status code — the request fails). */
function render(
  inputs: Record<string, unknown> = {},
  extra: Provider[] = [],
  vehicles: object[] | number = [],
) {
  const employees = {
    create: vi.fn(async () => employeeDetails({ id: 'e9' })),
    update: vi.fn(async () =>
      employeeDetails({ changes: [{ id: 'c1', letter: null, skipped: false }] as never }),
    ),
  };
  const letters = { createExternalNotice: vi.fn(async () => ({ id: 'l1' })) };
  const page = renderPage<EmployeeFormComponent, State>(EmployeeFormComponent, {
    inputs,
    providers: [
      { provide: EmployeesService, useValue: employees },
      { provide: LettersService, useValue: letters },
      ...extra,
    ],
  });
  page.http
    .match(() => true)
    .forEach((r) => {
      if (!r.request.url.endsWith('/vto/vehicles')) r.flush({ mobilizationUntil: '2027-02-05' });
      else if (typeof vehicles === 'number') r.flush('x', { status: vehicles, statusText: 'x' });
      else r.flush(vehicles);
    });
  return { ...page, employees, letters };
}

/** A new card filled in with a fictional person — the fields the form requires. */
/** A filled education entry (every field of it is required). */
const EDUCATION = {
  level: 'Повна вища освіта',
  institution: 'Вигаданий університет',
  specialty: 'Інженерія',
  document: 'диплом ВГ 000001',
  documentDate: '2012-06-30',
};

function fill(s: State) {
  s.model.update((m) => ({
    ...m,
    lastName: 'Вигаданий',
    firstName: 'Петро',
    middleName: 'Іванович',
    gender: 'F',
    birthDate: '1990-01-01',
    position: 'Інженер',
    hireDate: '2020-01-01',
    legalEntityId: 'le1',
    rnokpp: '1111111118',
    personnelNumber: '007',
    registeredAddress: 'м. Львів, вул. Тестова, 5',
    passportType: 'ID_CARD',
    passportNumber: '000000001',
    passportIssuedAt: '2016-01-01',
    passportIssuedBy: '4610',
    educations: [EDUCATION],
    militaryRegistered: false,
    positions: m.positions.length
      ? m.positions.map((p) => ({ ...p, position: 'Інженер', since: '2020-01-01' }))
      : [
          {
            position: 'Інженер',
            department: '',
            since: '2020-01-01',
            orderDocName: '',
            orderNumber: '',
            orderDate: '',
          },
        ],
  }));
}

describe('EmployeeFormComponent — нова картка', () => {
  it('порожня — не зберігає, показує помилки й переходить до першої', async () => {
    const { s, employees } = render();
    expect(s.isEdit()).toBe(false);
    await s.save(submitEvent());
    expect(employees.create).not.toHaveBeenCalled();
    expect(s.saveError()).toContain('виправте позначені поля');
    expect(s.errorList().length).toBeGreaterThan(0);
    expect(Object.values(s.tabErrors()).some(Boolean)).toBe(true);
  });

  it('обов’язкові поля: особисті, паспорт (серія — лише в книжечки), освіта, військовий облік', async () => {
    const { s, update } = render();
    const keys = () => s.errorList().map((x) => x.key);
    fill(s);
    s.model.update((m) => ({
      ...m,
      rnokpp: '',
      registeredAddress: '',
      passportNumber: '',
      educations: [{ ...EDUCATION, level: 'Повна загальна середня освіта (ПЗСО)', specialty: '' }],
    }));
    update();
    await s.save(submitEvent());
    expect(keys()).toEqual(
      expect.arrayContaining(['rnokpp', 'registeredAddress', 'passportNumber']),
    );
    expect(keys()).not.toContain('passportSeries');
    expect(keys()).not.toContain('specialty');
    expect(keys()).not.toContain('registryNumber');

    s.model.update((m) => ({ ...m, passportType: 'BOOK', militaryRegistered: true }));
    update();
    expect(keys()).toEqual(
      expect.arrayContaining([
        'passportSeries',
        'rankCode',
        'registryNumber',
        'tckId',
        'tckRegisteredAt',
      ]),
    );
    // fitness is optional; its basis is asked only once a fitness is chosen
    expect(keys()).not.toContain('fitness');
    expect(keys()).not.toContain('fitnessBasis');
    s.model.update((m) => ({ ...m, fitness: 'придатний', fitnessBasis: '' }));
    update();
    expect(keys()).toContain('fitnessBasis');
  });

  it('заповнена — створює і переходить до картки', async () => {
    const { s, employees, navigate, toast, update } = render();
    fill(s);
    update();
    await s.save(submitEvent());
    expect(employees.create).toHaveBeenCalledWith(
      expect.objectContaining({ lastName: 'Вигаданий', firstName: 'Петро' }),
    );
    expect(navigate).toHaveBeenCalledWith(['/employees', 'e9']);
    expect(toast.success).toHaveBeenCalledWith('Збережено');
  });

  it('помилки сервера — під полями; інша помилка — текстом над формою', async () => {
    const { s, employees, update } = render();
    fill(s);
    update();
    employees.create.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'Bad', errors: [{ field: 'rnokpp', message: 'Невірний РНОКПП' }] },
      }),
    );
    await s.save(submitEvent());
    expect(s.saveError()).toBeTruthy();
    employees.create.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 500, error: { message: 'Збій' } }),
    );
    await s.save(submitEvent());
    expect(s.saveError()).toBeTruthy();
  });

  it('чоловік — на військовому обліку за замовчуванням; ТЦК — з «ким виданий» документа', () => {
    const { s, update } = render();
    s.model.update((m) => ({ ...m, gender: 'M' }));
    update();
    expect(s.model()['militaryRegistered']).toBe(true);
    s.addDocument();
    s.model.update((m) => ({
      ...m,
      militaryDocuments: [{ ...m.militaryDocuments[0], issuedBy: 'Шевченківським РТЦК та СП' }],
    }));
    update();
    expect(s.model()['tckId']).toBe('t1');
    expect(s.tckAutoFilled()).toBe(true);
  });

  it('списки в картці: родина, документи, посади, освіта; вид відстрочки', () => {
    const { s, update } = render();
    fill(s);
    s.addFamilyMember('WIFE');
    s.addFamilyMember('HUSBAND');
    expect(s.model().familyMembers).toHaveLength(2);
    s.removeFamilyMember(0);
    expect(s.model().familyMembers).toHaveLength(1);
    s.addDocument();
    s.model.update((m) => ({
      ...m,
      militaryDocuments: [{ ...m.militaryDocuments[0], number: '123', series: 'АА' }],
    }));
    update();
    s.model.update((m) => ({
      ...m,
      militaryDocuments: [
        { ...m.militaryDocuments[0], type: 'військово-обліковий документ в електронній формі' },
      ],
    }));
    update();
    expect(s.model().militaryDocuments[0].number).toBe('');
    s.removeDocument(0);
    s.addPosition();
    s.addPosition();
    expect(s.model().positions.length).toBeGreaterThanOrEqual(2);
    s.removePosition(0);
    s.addEducation();
    s.removeEducation(0);
    s.setDeferralKind('UNTIL_MOBILIZATION_END');
    expect(s.model()['deferralKind']).toBe('UNTIL_MOBILIZATION_END');
    expect(s.isElectronic('військово-обліковий документ в електронній формі')).toBe(true);
    expect(s.relationLabel('WIFE')).toBe('WIFE');
    expect(s.completion()).toBeTruthy();
    expect(s.sections().length).toBeGreaterThan(0);
    expect(s.preview()).toBeTruthy();
  });

  it('перехід до поля з помилкою — на його вкладку', () => {
    const { s } = render();
    s.goTo({ key: 'hireDate', tab: 'work' });
    expect(s.tab()).toBe('work');
  });

  it('скасувати — до списку', () => {
    const { s, navigate } = render();
    s.cancel();
    expect(navigate).toHaveBeenCalledWith(['/employees']);
  });
});

describe('EmployeeFormComponent — що не редагується з картки', () => {
  it('табельний, РНОКПП і дата народження заблоковані; паспорт — лише через «Новий паспорт»', async () => {
    const { s, el, update } = render({ id: 'e1', employee: employeeDetails() });
    expect(s.identityLocked()).toBe(true);
    expect(s.passportLocked()).toBe(true);
    update();
    const rnokpp = [...el.querySelectorAll('ui-form-field')].find((f) =>
      f.textContent?.includes('РНОКПП'),
    );
    expect(rnokpp?.querySelector('input')?.disabled).toBe(true);
    expect(rnokpp?.textContent).toContain('Не змінюється після створення картки');
    s.tab.set('passport');
    update();
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Новий паспорт'),
    );
    expect(button).toBeTruthy();
    button!.click();
    expect(s.passportDialog()).toBe(true);
  });

  it('нова картка — усе відкрите; наказ про прийняття показано в першій посаді', () => {
    const { s } = render();
    expect(s.identityLocked()).toBe(false);
    expect(s.passportLocked()).toBe(false);
    s.model.update((m) => ({
      ...m,
      hireOrderDocName: 'наказ',
      hireOrderNumber: '15-к',
      hireOrderDate: '2026-10-30',
    }));
    expect(s.hireOrderText()).toBe('наказ № 15-к від 30.10.2026');
  });
});

describe('EmployeeFormComponent — редагування', () => {
  it('змінене поле — у переліку змін; збереження з чергою для ТЦК', async () => {
    const e = employeeDetails({ gender: 'F', rankCode: null, militaryRegistered: false } as never);
    const { s, employees, toast, update } = render({ id: 'e1', employee: e });
    expect(s.isEdit()).toBe(true);
    s.model.update((m) => ({ ...m, lastName: 'Змінений', educations: [EDUCATION] }));
    update();
    expect(s.changedLabels().length).toBeGreaterThan(0);
    await s.save(submitEvent());
    expect(s.errorList().map((x) => x.key)).toEqual([]);
    expect(employees.update).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ lastName: 'Змінений' }),
    );
    expect(toast.success).toHaveBeenCalledWith('Збережено. У черзі для ТЦК: 1');
  });

  it('номер і дата повідомлення про прийняття: неповні — не зберігає', async () => {
    const { s, employees } = render({ id: 'e1', employee: employeeDetails() });
    s.setNotice('HIRE', 'number', '15');
    await s.save(submitEvent());
    expect(s.hireNoticeError()).toBeTruthy();
    expect(employees.update).not.toHaveBeenCalled();
    expect(s.saveError()).toContain('листа до ТЦК');
  });

  it('скасувати — до картки', () => {
    const { s, navigate } = render({ id: 'e1', employee: employeeDetails() });
    s.cancel();
    expect(navigate).toHaveBeenCalledWith(['/employees', 'e1']);
  });
});

/** Directories of a test: two ranks and short lists — enough to draw every tab. */
const RANKS = [
  {
    code: 0,
    army: 'рядовий (призовник)',
    navy: 'матрос',
    ageLimit: 60,
    composition: 'CONSCRIPT',
    compositionLabel: 'призовники',
  },
  {
    code: 3,
    army: 'сержант',
    navy: 'старшина 2 статті',
    ageLimit: 60,
    composition: 'JUNIOR_NCO',
    compositionLabel: 'сержанти',
  },
  {
    code: 12,
    army: 'лейтенант',
    navy: 'лейтенант',
    ageLimit: 60,
    composition: 'JUNIOR_OFFICER',
    compositionLabel: 'офіцери',
  },
];
const richDictionaries = () => ({
  provide: DictionariesService,
  useValue: {
    ...dictionariesStub(),
    ranks: () => RANKS,
    rank: (code: number) => RANKS.find((r) => r.code === code),
    dictionaries: () => ({
      militaryDocumentTypes: [
        'військовий квиток',
        'військово-обліковий документ в електронній формі',
      ],
      fitnessStatuses: ['придатний'],
      educationLevels: ['вища'],
      maritalStatuses: [{ value: 'MARRIED', labelM: 'одружений', labelF: 'заміжня' }],
      familyRelations: [{ value: 'WIFE', label: 'Дружина' }],
      listSections: [{ value: 'OFFICERS', label: 'Офіцери' }],
    }),
  },
});

describe('EmployeeFormComponent — усі вкладки', () => {
  it('кожна вкладка малюється: офіцер, сержант, призовник; паспорт-книжка; ВЛК', () => {
    const e = employeeDetails({ gender: 'M', militaryRegistered: true } as never);
    const { s, update, el } = render({ id: 'e1', employee: e }, [richDictionaries()]);
    for (const code of ['12', '3', '0']) {
      s.model.update((m) => ({
        ...m,
        rankCode: code,
        passportType: code === '0' ? 'ID_CARD' : 'BOOK',
        passportNumber: '123456',
        fitnessDate: '2026-01-10',
        nextVlkDate: '2025-01-01',
        reserveTeamNumber: code === '3' ? '7' : '',
        navy: code === '3',
      }));
      for (const tab of [
        'personal',
        'passport',
        'education',
        'family',
        'work',
        'military',
        'notes',
      ]) {
        s.tab.set(tab);
        update();
      }
    }
    s.addFamilyMember('WIFE');
    update();
    expect(s.relationLabel('WIFE')).toBe('Дружина');
    expect(el.textContent).toContain('Примітки');
  });
});

/** The ranks the rules are checked with: current, old titles (with their equivalents) and «Інше звання». */
const RULE_RANKS = [
  {
    code: 0,
    army: 'призовник',
    navy: 'призовник',
    ageLimit: 60,
    composition: 'CONSCRIPT',
    compositionLabel: 'призовник',
  },
  {
    code: 2,
    army: 'солдат',
    navy: 'матрос',
    ageLimit: 60,
    composition: 'PRIVATE',
    compositionLabel: 'рядовий склад',
  },
  {
    code: 21,
    army: 'генерал-лейтенант',
    navy: 'віце-адмірал',
    ageLimit: 65,
    composition: 'HIGHER_OFFICER',
    compositionLabel: 'вищий офіцерський склад',
  },
  {
    code: -1,
    army: 'рядовий',
    navy: 'матрос',
    ageLimit: 60,
    composition: 'PRIVATE',
    compositionLabel: 'рядовий склад',
    legacy: true,
    equivalent: 2,
  },
  {
    code: -6,
    army: 'генерал-полковник',
    navy: 'генерал-полковник',
    ageLimit: 65,
    composition: 'HIGHER_OFFICER',
    compositionLabel: 'вищий офіцерський склад',
    legacy: true,
    equivalent: 21,
  },
  {
    code: -99,
    army: 'інше звання',
    navy: 'інше звання',
    ageLimit: 60,
    composition: 'PRIVATE',
    compositionLabel: '',
    legacy: true,
    custom: true,
  },
];

type FieldState = () => { errors: () => { message?: string }[]; disabled: () => boolean };
type RuleState = State & {
  isOfficer: () => boolean;
  isCustomRank: () => boolean;
  rankHint: () => string;
  vosHint: () => string;
  rankOptions: () => { value: string; label: string; group?: string }[];
  f: Record<string, FieldState>;
};

describe('EmployeeFormComponent — чинні й старі звання, «Інше звання»', () => {
  const ruleDictionaries = () => ({
    provide: DictionariesService,
    useValue: {
      ...dictionariesStub(),
      ranks: () => RULE_RANKS,
      rank: (code: number) => RULE_RANKS.find((r) => r.code === code),
    },
  });
  const setup = (patch: Record<string, unknown>) => {
    const { s, update } = render({}, [ruleDictionaries()]);
    const r = s as unknown as RuleState;
    r.model.update((m) => ({ ...m, gender: 'M', militaryRegistered: true, ...patch }));
    update();
    const errors = (key: string) =>
      r.f[key]()
        .errors()
        .map((e) => e.message);
    return { r, errors };
  };

  it('список — дві групи: чинні звання, старі звання з «Іншим званням» в кінці', () => {
    const { r } = setup({});
    const options = r.rankOptions();
    expect(options.map((o) => [o.label, o.group])).toEqual([
      ['призовник', 'Чинні звання'],
      ['солдат', 'Чинні звання'],
      ['генерал-лейтенант', 'Чинні звання'],
      ['рядовий', 'Старі звання (з документів)'],
      ['генерал-полковник', 'Старі звання (з документів)'],
      ['Інше звання…', 'Старі звання (з документів)'],
    ]);
  });

  it('генерал-полковник — офіцер: ВОС 6 цифр, профіль підготовки відкритий', () => {
    const { r, errors } = setup({ rankCode: '-6', vos: '837' });
    expect(r.isOfficer()).toBe(true);
    expect(errors('vos')).toContain(MESSAGE.vosOfficer);
    expect(r.f['trainingProfile']().disabled()).toBe(false);
    expect(r.rankHint()).toBe('вищий офіцерський склад; тепер — генерал-лейтенант');
    r.model.update((m) => ({ ...m, vos: '021101' }));
    expect(errors('vos')).toEqual([]);
  });

  it('рядовий — рядовий склад: ВОС 6 цифр приймається й зберігається як 3', () => {
    const { r, errors } = setup({ rankCode: '-1', vos: '999097' });
    expect(r.isOfficer()).toBe(false);
    expect(r.rankHint()).toBe('рядовий склад; тепер — солдат');
    expect(errors('vos')).toEqual([]);
    expect(r.vosHint()).toContain('«999»');
    expect(r.f['trainingProfile']().disabled()).toBe(true);
  });

  it('«Інше звання»: назва й склад обов’язкові; офіцерський склад — офіцер', () => {
    const { r, errors } = setup({ rankCode: '-99' });
    expect(r.isCustomRank()).toBe(true);
    expect(errors('rankCustom')).toEqual(['Вкажіть звання, як у документі']);
    expect(errors('rankCustomComposition')).toEqual(['Оберіть склад']);
    r.model.update((m) => ({
      ...m,
      rankCustom: 'полковник юстиції',
      rankCustomComposition: 'SENIOR_OFFICER',
    }));
    expect(errors('rankCustom')).toEqual([]);
    expect(r.isOfficer()).toBe(true);
    expect(r.rankHint()).toBe('старший офіцерський склад');
    r.model.update((m) => ({ ...m, rankCustomComposition: 'SENIOR_NCO', vos: '999097' }));
    expect(r.isOfficer()).toBe(false);
    expect(r.vosHint()).toContain('«999»');
    // another rank — the fields are not asked
    r.model.update((m) => ({ ...m, rankCode: '2', rankCustom: '' }));
    expect(errors('rankCustom')).toEqual([]);
  });
});

describe('EmployeeFormComponent — водій (ВТО)', () => {
  const vehicle = (over: Record<string, unknown> = {}) => ({
    id: 'v1',
    legalEntityId: 'le1',
    brand: 'Вигадана Марка',
    plateNumber: 'ВС 0000 АА',
    driverEmployeeId: 'e1',
    disposedAt: null,
    ...over,
  });

  /** The work tab of a saved card; the vehicles request is answered with `vehicles`. */
  async function renderWork(vehicles: object[] | number) {
    const r = render({ id: 'e1', employee: employeeDetails() }, [], vehicles);
    r.s.tab.set('work');
    await r.fixture.whenStable();
    r.update();
    return r;
  }

  it('прапорець «Водій» іде у запиті збереження і не створює повідомлень до ТЦК', async () => {
    const e = employeeDetails({ gender: 'F', rankCode: null, militaryRegistered: false } as never);
    const { s, employees, update } = render({ id: 'e1', employee: e });
    s.model.update((m) => ({ ...m, isDriver: true, educations: [EDUCATION] }));
    update();
    expect(s.changedLabels()).toEqual([]);
    await s.save(submitEvent());
    expect(employees.update).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ isDriver: true }),
    );
  });

  it('зміна «Водій» на збереженій картці — поле «Зміни діють з» без черги ТЦК; дата йде в changeMeta', async () => {
    const e = employeeDetails({ gender: 'F', rankCode: null, militaryRegistered: false } as never);
    const { s, el, employees, update } = render({ id: 'e1', employee: e });
    expect(el.textContent).not.toContain('Змінено позначку «Водій');
    s.model.update((m) => ({ ...m, isDriver: true, educations: [EDUCATION] }));
    update();
    expect(el.textContent).toContain('Змінено позначку «Водій (оператор, машиніст)»');
    expect(el.textContent).toContain('Зміни діють з');
    expect(el.textContent).not.toContain('у чергу для ТЦК');
    expect(s.changedLabels()).toEqual([]);

    // cleared — required, nothing is sent
    s.model.update((m) => ({ ...m, changeEffectiveDate: '' }));
    update();
    await s.save(submitEvent());
    expect(employees.update).not.toHaveBeenCalled();

    s.model.update((m) => ({ ...m, changeEffectiveDate: '2026-09-01' }));
    update();
    await s.save(submitEvent());
    expect(employees.update).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        isDriver: true,
        changeMeta: expect.objectContaining({ effectiveDate: '2026-09-01' }),
      }),
    );
  });

  it('без зміни «Водій» і змін для ТЦК — дату не питає й changeMeta не шле', async () => {
    const e = employeeDetails({ gender: 'F', rankCode: null, militaryRegistered: false } as never);
    const { s, el, employees, update } = render({ id: 'e1', employee: e });
    s.model.update((m) => ({ ...m, notes: 'примітка', educations: [EDUCATION] }));
    update();
    expect(el.textContent).not.toContain('Зміни діють з');
    await s.save(submitEvent());
    expect(employees.update).toHaveBeenCalledWith(
      'e1',
      expect.not.objectContaining({ changeMeta: expect.anything() }),
    );
  });

  it('закріплений транспорт показано з посиланням на сторінку ВТО', async () => {
    const r = await renderWork([vehicle()]);
    expect(r.el.textContent).toContain('Закріплений транспорт');
    expect(r.el.textContent).toContain('Вигадана Марка, ВС 0000 АА');
    expect(r.el.querySelector('a[href*="/vto/vehicles"]')?.getAttribute('href')).toContain(
      'entity=le1',
    );
  });

  it('чужий або списаний транспорт — рядка немає', async () => {
    const r = await renderWork([
      vehicle({ driverEmployeeId: 'other' }),
      vehicle({ disposedAt: '2025-01-01' }),
    ]);
    expect(r.el.textContent).not.toContain('Закріплений транспорт');
    expect(r.el.textContent).toContain('Військово-транспортний обов’язок');
  });

  it('помилка завантаження транспорту — мовчки, без тосту', async () => {
    const r = await renderWork(403);
    expect(r.el.textContent).not.toContain('Закріплений транспорт');
    expect(r.toast.error).not.toHaveBeenCalled();
  });
});
