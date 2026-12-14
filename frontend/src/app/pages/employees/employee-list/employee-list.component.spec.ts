import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { EmployeeList } from '../../../shared/interfaces/employee.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, internals, listItem } from '../../../testing/fixtures.testing';
import { UiToastService } from '@mr/ui';
import { LettersService } from '../../../shared/services/letters.service';
import { EmployeesService } from '../../../shared/services/employees.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { EmployeeListComponent } from './employee-list.component';

const LIST = {
  date: '2026-11-24',
  total: 3,
  items: [
    listItem({ id: 'e1', lastName: 'Бойко', personnelNumber: '001' }),
    listItem({
      id: 'e2',
      lastName: 'Антоненко',
      legalEntityId: 'le2',
      pendingChanges: 2,
      warnings: [{ level: 'danger', code: 'x' }],
    }),
    listItem({
      id: 'e3',
      lastName: 'Ващук',
      dismissalDate: '2026-10-01',
      dismissalOrderNumber: '12-к',
      dismissalNotice: { status: 'PENDING', letterNumber: null, deadline: '2026-10-08' },
    }),
  ],
} as unknown as EmployeeList;

function render(
  inputs: Record<string, string> = {},
  createChangeNotices = vi.fn(),
  dict: object = dictionariesStub(),
) {
  const toast = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: UiToastService, useValue: toast },
      { provide: LettersService, useValue: { createChangeNotices } },
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: authStub() },
      { provide: DictionariesService, useValue: dict },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EmployeeListComponent);
  fixture.componentRef.setInput('list', LIST);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return { fixture, navigate, toast, el: fixture.nativeElement as HTMLElement };
}

type State = {
  currentView: () => string;
  items: () => { id: string }[];
  workingCount: () => number;
  counts: () => Map<string, number>;
  dismissedView: () => boolean;
  dismissedXlsxUrl: () => string;
  toggle: (id: string) => void;
  toggleAll: () => void;
  allSelected: () => boolean;
  clearSelection: () => void;
  selectedExtractUrl: () => string | null;
  preview: (i: { id: string }) => void;
  previewItem: () => { id: string } | null;
  employeeActions: (i: object, previewed: boolean) => { label: string; run: () => void }[];
  setView: (v: string) => void;
  createLetter: () => Promise<void>;
  selected: () => Set<string>;
};

/** Buttons and download links of the rows outside their menus. */
const rowButtons = (el: HTMLElement) =>
  [
    ...el.querySelectorAll(
      'tbody button, tbody ui-button, tbody ui-icon-button, tbody a[download]',
    ),
  ].filter((b) => !b.closest('ui-menu'));

describe('EmployeeListComponent — дві таблиці: працюють і звільнені', () => {
  it('«Працюють» — без звільнених; табельний номер у таблиці', () => {
    const { fixture, el } = render();
    const s = internals<State>(fixture.componentInstance);
    expect(s.currentView()).toBe('all');
    expect(s.items().map((i) => i.id)).toEqual(['e1', 'e2']);
    expect(s.workingCount()).toBe(2);
    expect(s.counts().get('dismissed')).toBe(1);
    expect(el.textContent).toContain('001');
  });

  it('«Звільнені» — окрема таблиця з наказом, повідомленням ТЦК і вивантаженням .xlsx', () => {
    const { fixture, el } = render({ view: 'dismissed', search: 'Ващ', entity: 'le1' });
    const s = internals<State>(fixture.componentInstance);
    expect(s.dismissedView()).toBe(true);
    expect(s.items().map((i) => i.id)).toEqual(['e3']);
    expect(s.dismissedXlsxUrl()).toBe(
      'api/employees/dismissed.xlsx?legalEntityId=le1&search=%D0%92%D0%B0%D1%89',
    );
    expect(el.textContent).toContain('12-к');
    expect(el.querySelector('a[href*="dismissed.xlsx"]')).not.toBeNull();
  });

  it('дії рядків — лише в меню; короткі заголовки з повною назвою в підказці', () => {
    const { el } = render();
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(2);
    expect(rowButtons(el)).toHaveLength(0);
    expect(el.querySelector('th[title="Табельний номер"]')?.textContent?.trim()).toBe('Таб. №');
    TestBed.resetTestingModule();
    const dismissed = render({ view: 'dismissed' }).el;
    expect(dismissed.querySelectorAll('tbody ui-menu')).toHaveLength(1);
    expect(rowButtons(dismissed)).toHaveLength(0);
    const headers = [...dismissed.querySelectorAll('thead th')].map((th) => [
      th.textContent?.trim(),
      th.getAttribute('title'),
    ]);
    expect(headers).toContainEqual(['Звільн.', 'Дата звільнення']);
    expect(headers).toContainEqual(['Пов. ТЦК', 'Повідомлення ТЦК про звільнення']);
  });

  it('старі посилання: ?status=dismissed і ?warnings=1', () => {
    expect(
      internals<State>(render({ status: 'dismissed' }).fixture.componentInstance).currentView(),
    ).toBe('dismissed');
    TestBed.resetTestingModule();
    expect(
      internals<State>(render({ warnings: '1' }).fixture.componentInstance).currentView(),
    ).toBe('attention');
  });

  it('вибір рядків: витяг лише для однієї юрособи', () => {
    const { fixture } = render();
    const s = internals<State>(fixture.componentInstance);
    s.toggle('e1');
    expect(s.selectedExtractUrl()).toContain('ids=e1');
    s.toggle('e2');
    expect(s.selectedExtractUrl()).toBeNull();
    s.toggleAll();
    expect(s.allSelected()).toBe(false);
    s.clearSelection();
    s.toggleAll();
    expect(s.allSelected()).toBe(true);
  });

  it('«Сформувати лист ТЦК»: лист по вибраних — одразу відкривається він, а не список', async () => {
    const create = vi
      .fn()
      .mockResolvedValue([{ id: 'L1', number: '15', notices: [{ employeeId: 'e2' }] }]);
    const { fixture, navigate, toast, el } = render({}, create);
    const s = internals<State>(fixture.componentInstance);
    s.toggle('e1');
    s.toggle('e2');
    fixture.detectChanges();
    const bar = [...el.querySelectorAll('ui-button')].find((b) =>
      b.textContent?.includes('Сформувати лист ТЦК'),
    );
    expect(bar).toBeTruthy();
    await s.createLetter();
    expect(create).toHaveBeenCalledWith(['e1', 'e2']);
    expect(navigate).toHaveBeenCalledWith(['/letters', 'L1']);
    expect(toast.success).toHaveBeenCalledWith(
      'Лист вих. № 15 сформовано. Без змін для повідомлення — пропущено: 1',
    );
    expect(s.selected().size).toBe(0);
  });

  it('«Сформувати лист ТЦК»: кілька листів — список листів-повідомлень; немає змін — помилка, вибір лишається', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 'L1', number: '15', notices: [{ employeeId: 'e1' }] },
        { id: 'L2', number: '16', notices: [{ employeeId: 'e2' }] },
      ])
      .mockRejectedValueOnce({ error: { message: 'Немає змін, про які потрібно повідомити' } });
    const { fixture, navigate, toast } = render({}, create);
    const s = internals<State>(fixture.componentInstance);
    s.toggleAll();
    await s.createLetter();
    expect(navigate).toHaveBeenCalledWith(['/letters'], { queryParams: { type: 'CHANGE_NOTICE' } });
    s.toggle('e1');
    await s.createLetter();
    expect(toast.error).toHaveBeenCalled();
    expect(s.selected().has('e1')).toBe(true);
  });

  it('перегляд збоку і дії рядка: редагувати, копіювати', () => {
    const { fixture, navigate } = render();
    const s = internals<State>(fixture.componentInstance);
    const item = s.items()[0];
    s.preview(item);
    expect(s.previewItem()?.id).toBe('e1');
    const actions = s.employeeActions(item, true);
    expect(actions.map((a) => a.label)).toEqual(['Сховати перегляд', 'Редагувати', 'Копіювати']);
    actions[1].run();
    expect(navigate).toHaveBeenCalledWith(['/employees', 'e1', 'edit']);
    actions[2].run();
    expect(navigate).toHaveBeenCalledWith(['/employees', 'new'], { queryParams: { copy: 'e1' } });
    s.setView('dismissed');
    expect(s.previewItem()).toBeNull();
  });
});

describe('EmployeeListComponent — правила військового обліку й опис справи', () => {
  type RulesState = {
    documentActions: () => {
      label: string;
      disabled?: boolean;
      hint?: string;
      run?: () => unknown;
    }[];
    toggle: (id: string) => void;
    selectedRulesSheetUrl: () => string | null;
    openRules: () => void;
    rulesOpen: () => boolean;
    rulesDate: { set: (v: string) => void; (): string };
    rulesDateError: () => string;
    acknowledgeRules: () => Promise<void>;
    items: () => { id: string; warnings: { code: string }[] }[];
    selected: () => Set<string>;
  };

  it('меню «Документи»: правила — завжди; аркуш і опис справи — для однієї юрособи', () => {
    const { fixture } = render({ entity: 'le1' });
    const s = internals<RulesState>(fixture.componentInstance);
    const download = vi
      .spyOn(TestBed.inject(FileDownloadService), 'download')
      .mockResolvedValue(undefined);
    const [rules, sheet, inventory] = s.documentActions();
    expect([rules.label, sheet.label, inventory.label]).toEqual([
      'Правила військового обліку .docx',
      'Аркуш ознайомлення .docx',
      'Опис справи (копії ВОД) .docx',
    ]);
    expect(sheet.disabled).toBe(false);
    void rules.run?.();
    void sheet.run?.();
    void inventory.run?.();
    expect(download.mock.calls.map((c) => c[0])).toEqual([
      'api/employees/rules.docx',
      'api/employees/rules-sheet.docx?entity=le1',
      'api/employees/case-inventory.docx?entity=le1',
    ]);
  });

  it('кілька юросіб без фільтра — аркуш і опис справи недоступні з підказкою', () => {
    const { fixture } = render({}, vi.fn(), {
      ...dictionariesStub(),
      severalLegalEntities: () => true,
    });
    const [, sheet, inventory] = internals<RulesState>(fixture.componentInstance).documentActions();
    expect(sheet.disabled).toBe(true);
    expect(inventory.disabled).toBe(true);
    expect(sheet.hint).toContain('Оберіть юридичну особу');
  });

  it('вибрані: аркуш для них (одна юрособа); «Ознайомлені з правилами» — дата, позначка, попередження зникає', async () => {
    const list = {
      ...LIST,
      items: [
        listItem({ id: 'e1', warnings: [{ level: 'warning', code: 'RULES_NOT_ACKNOWLEDGED' }] }),
        listItem({ id: 'e4', lastName: 'Дмитренко' }),
      ],
    } as unknown as EmployeeList;
    const { fixture, toast, el } = render();
    fixture.componentRef.setInput('list', list);
    fixture.detectChanges();
    const s = internals<RulesState>(fixture.componentInstance);
    const acknowledge = vi
      .spyOn(TestBed.inject(EmployeesService), 'acknowledgeRules')
      .mockResolvedValue({ updated: 1, unchanged: 0 });
    s.toggle('e1');
    fixture.detectChanges();
    expect(s.selectedRulesSheetUrl()).toBe('api/employees/rules-sheet.docx?ids=e1');
    expect(el.textContent).toContain('Ознайомлені з правилами');
    s.openRules();
    expect(s.rulesOpen()).toBe(true);
    s.rulesDate.set('2999-01-01');
    expect(s.rulesDateError()).toBe('Дата ще не настала');
    await s.acknowledgeRules();
    expect(acknowledge).not.toHaveBeenCalled();
    s.rulesDate.set('2026-12-01');
    await s.acknowledgeRules();
    expect(acknowledge).toHaveBeenCalledWith(['e1'], '2026-12-01');
    expect(toast.success).toHaveBeenCalledWith('Позначено ознайомленими: 1');
    expect(s.rulesOpen()).toBe(false);
    expect(s.selected().size).toBe(0);
    expect(s.items().find((i) => i.id === 'e1')?.warnings).toEqual([]);
  });

  it('помилка сервера — повідомлення, вікно лишається відкритим', async () => {
    const { fixture, toast } = render();
    const s = internals<RulesState>(fixture.componentInstance);
    vi.spyOn(TestBed.inject(EmployeesService), 'acknowledgeRules').mockRejectedValue(
      new Error('Працівника не знайдено'),
    );
    s.toggle('e1');
    s.openRules();
    await s.acknowledgeRules();
    expect(toast.error).toHaveBeenCalled();
    expect(s.rulesOpen()).toBe(true);
  });
});
