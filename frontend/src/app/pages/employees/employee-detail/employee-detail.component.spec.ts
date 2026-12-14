import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { EmployeeDetails } from '../../../shared/interfaces/employee.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { EmployeesService } from '../../../shared/services/employees.service';
import { LettersService } from '../../../shared/services/letters.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import type { EmployeeNotice } from '../../../shared/interfaces/letter.interface';
import {
  authStub,
  dictionariesStub,
  employeeDetails,
  internals,
  toastStub,
} from '../../../testing/fixtures.testing';
import { EmployeeDetailComponent } from './employee-detail.component';
import { UiToastService } from '@mr/ui';

let toast: ReturnType<typeof toastStub>;
let letters: Record<string, ReturnType<typeof vi.fn> | ((...a: never[]) => string)>;
let employees: Record<string, ReturnType<typeof vi.fn>>;
let download: ReturnType<typeof vi.fn>;
/** What «Історія змін» of the card answers. */
let auditEntries: unknown[] = [];

afterEach(() => {
  auditEntries = [];
});

/** `vehicles` — the answer of the vehicles request of the card (a status code — the request fails). */
function render(
  over: Partial<EmployeeDetails> = {},
  auth = authStub(),
  vehicles: object[] | number = [],
) {
  toast = toastStub();
  download = vi.fn(async () => undefined);
  letters = {
    createChangeNotice: vi.fn(async () => ({ id: 'l1', number: 'ВО-9' })),
    noticeDocxUrl: (id: string) => `api/change-notices/${id}/docx`,
    documentUrl: (id: string) => `api/letters/${id}/docx`,
  };
  employees = {
    updateChange: vi.fn(async () => ({})),
    // «Копії військово-облікових документів» of the card
    files: vi.fn(async () => []),
    fileUrl: vi.fn((id: string, fileId: string) => `api/employees/${id}/files/${fileId}`),
    auditResource: vi.fn(() => ({
      value: () => auditEntries,
      isLoading: () => false,
      error: () => null,
    })),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: auth },
      { provide: DictionariesService, useValue: dictionariesStub() },
      { provide: UiToastService, useValue: toast },
      { provide: LettersService, useValue: letters },
      { provide: EmployeesService, useValue: employees },
      { provide: FileDownloadService, useValue: { download, busy: () => null } },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EmployeeDetailComponent);
  const e = employeeDetails({
    fieldHistory: [
      {
        id: 'h1',
        field: 'phone',
        oldValue: '+380500000000',
        newValue: '+380501111111',
        effectiveDate: '2026-10-01',
        oldEffectiveDate: null,
        basis: '',
        createdAt: '2026-10-01T10:00:00Z',
      },
      {
        id: 'h2',
        field: 'tck',
        oldValue: 'Франківський РТЦК та СП',
        newValue: 'Шевченківський РТЦК та СП',
        effectiveDate: '2020-02-01',
        oldEffectiveDate: '2015-05-05',
        basis: '',
        createdAt: '2020-02-01T10:00:00Z',
      },
    ],
    changes: [
      {
        id: 'c1',
        type: 'LAST_NAME',
        typeLabel: 'Зміна прізвища',
        oldValue: 'А',
        newValue: 'Б',
        effectiveDate: '2026-11-01',
        basis: '',
        skipped: false,
        letter: null,
        deadline: '2026-11-08',
        overdue: false,
        createdAt: '',
      },
      {
        id: 'c2',
        type: 'HIRE',
        typeLabel: 'Прийняття',
        oldValue: '',
        newValue: 'Інженер',
        effectiveDate: '2020-01-01',
        basis: '',
        skipped: false,
        letter: { id: 'l0', number: '5', date: '2020-01-02', status: 'SENT' },
        deadline: '',
        overdue: false,
        createdAt: '',
      },
    ],
    derived: {
      fullName: 'Вигаданий Петро Іванович',
      warnings: [],
      listGroup: 'G2',
      rankTitle: 'солдат',
    } as never,
    ...over,
  } as Partial<EmployeeDetails>);
  fixture.componentRef.setInput('id', e.id);
  fixture.componentRef.setInput('employee', e);
  fixture.componentRef.setInput('notices', []);
  fixture.detectChanges();
  TestBed.inject(HttpTestingController)
    .match(() => true)
    .forEach((r) => {
      if (!r.request.url.endsWith('/vto/vehicles')) r.flush({ mobilizationUntil: '2027-02-05' });
      else if (typeof vehicles === 'number') r.flush('x', { status: vehicles, statusText: 'x' });
      else r.flush(vehicles);
    });
  fixture.detectChanges();
  return { fixture, navigate, el: fixture.nativeElement as HTMLElement };
}

type State = {
  sections: () => {
    title: string;
    rows: {
      label: string;
      value: string;
      since?: string;
      action?: { dialog: string };
      earlier?: string[];
    }[];
  }[];
  pendingChanges: () => { id: string }[];
  contactHistory: () => unknown[];
  extractUrl: () => string | null;
  dialog: () => string | null;
  openDialog: (d: string) => void;
  createNotice: () => Promise<void>;
  skipChange: (id: string) => Promise<void>;
  staffNotices: () => { key: string; notices: unknown[] }[];
  staffNoticeActions: (r: unknown) => { label: string; danger?: boolean; run?: () => unknown }[];
  noticeActions: (n: EmployeeNotice) => { label: string; danger?: boolean; run?: () => unknown }[];
  externalOpen: () => boolean;
};

/** A notice about hiring: made in the system (`own`) or entered by hand. */
const notice = (id: string, external: boolean): EmployeeNotice => ({
  id,
  letterId: `l-${id}`,
  sequence: 1,
  employeeId: 'e1',
  employeeName: 'Вигаданий Петро Іванович',
  changeType: 'HIRE',
  typeLabel: 'Прийняття',
  effectiveDate: '2020-01-01',
  createdAt: '',
  letter: {
    id: `l-${id}`,
    number: id === 'n1' ? '5' : '3',
    date: '2020-01-02',
    status: 'SENT',
    external,
  } as EmployeeNotice['letter'],
});

/** Buttons and download links of the rows outside their menus. */
const rowButtons = (el: HTMLElement) =>
  [
    ...el.querySelectorAll(
      'tbody button, tbody ui-button, tbody ui-icon-button, tbody a[download]',
    ),
  ].filter((b) => !b.closest('ui-menu'));

const rowOf = (s: State, label: string) =>
  s
    .sections()
    .flatMap((x) => x.rows)
    .find((r) => r.label.startsWith(label));

describe('EmployeeDetailComponent — картка працівника', () => {
  it('рядок «Водій (оператор, машиніст)»: так', () => {
    expect(render({ isDriver: true }).el.textContent).toMatch(/Водій \(оператор, машиніст\)\s*так/);
  });

  it('рядок «Водій (оператор, машиніст)»: ні', () => {
    expect(render({ isDriver: false }).el.textContent).toMatch(/Водій \(оператор, машиніст\)\s*ні/);
  });

  it('рядок «Ознайомлений з правилами військового обліку»: дата або «ні» з підказкою про п. 34', () => {
    const signed = internals<State>(
      render({ rulesAcknowledgedAt: '2026-12-01' }).fixture.componentInstance,
    );
    expect(rowOf(signed, 'Ознайомлений з правилами')?.value).toBe('01.12.2026');
    TestBed.resetTestingModule();
    const { el } = render({ rulesAcknowledgedAt: null });
    expect(el.textContent).toMatch(/Ознайомлений з правилами військового обліку\s*ні/);
    expect(el.textContent).toContain('п. 34');
  });

  it('розділ «Копії військово-облікових документів» є в картці й завантажує перелік', () => {
    const { el } = render();
    expect(el.querySelector('app-employee-files')).not.toBeNull();
    expect(el.textContent).toContain('Копії військово-облікових документів');
    expect(employees['files']).toHaveBeenCalledWith('e1');
  });

  it('немає кнопки «Видалити картку»; табельний номер у шапці', () => {
    const { el } = render();
    const buttons = [...el.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(buttons.some((t) => /Видалити картку/.test(t))).toBe(false);
    expect(el.textContent).toContain('таб. № 007');
  });

  it('ТЦК: з дати, кнопка «Змінити ТЦК», попередній ТЦК з датами', () => {
    const s = internals<State>(render().fixture.componentInstance);
    const tck = rowOf(s, 'ТЦК та СП')!;
    expect(tck.value).toBe('Шевченківський РТЦК та СП');
    expect(tck.since).toContain('01.02.2020');
    expect(tck.action?.dialog).toBe('tck');
    expect(tck.earlier?.join(' ')).toContain('Франківський РТЦК та СП');
  });

  it('звільненому змінювати контакти, паспорт і ТЦК не можна', () => {
    const s = internals<State>(render({ dismissalDate: '2026-10-01' }).fixture.componentInstance);
    expect(rowOf(s, 'ТЦК та СП')?.action).toBeUndefined();
  });

  it('черга змін для ТЦК — лише не включені до листа; історія контактів', () => {
    const s = internals<State>(render().fixture.componentInstance);
    expect(s.pendingChanges().map((c) => c.id)).toEqual(['c1']);
    expect(s.contactHistory().length).toBeGreaterThan(0);
    expect(s.extractUrl()).toContain('ids=e1');
  });

  it('діалоги контактів / паспорта / ТЦК відкриваються з картки', () => {
    const { fixture } = render();
    const s = internals<State>(fixture.componentInstance);
    s.openDialog('passport');
    fixture.detectChanges();
    expect(s.dialog()).toBe('passport');
  });

  it('лист до ТЦК: без ТЦК — підказка; з ТЦК — лист і перехід до нього', async () => {
    const noTck = render({ tckId: null, tck: null } as never);
    await internals<State>(noTck.fixture.componentInstance).createNotice();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Вкажіть ТЦК'));
    TestBed.resetTestingModule();
    const { fixture, navigate } = render();
    await internals<State>(fixture.componentInstance).createNotice();
    expect(letters['createChangeNotice']).toHaveBeenCalledWith('e1');
    expect(navigate).toHaveBeenCalledWith(['/letters', 'l1']);
  });

  it('дії рядків повідомлень — у меню: текст .docx, внести № і дату, видалити внесене вручну', async () => {
    const { fixture, el } = render();
    const s = internals<State>(fixture.componentInstance);
    const [own, external] = [notice('n1', false), notice('n2', true)];
    fixture.componentRef.setInput('notices', [own, external]);
    fixture.detectChanges();
    expect(rowButtons(el)).toHaveLength(0);
    expect(el.querySelectorAll('tbody ui-menu').length).toBeGreaterThanOrEqual(3);
    const hire = s.staffNotices().find((r) => r.key === 'HIRE')!;
    expect(s.staffNoticeActions(hire).map((a) => a.label)).toEqual([
      'Текст повідомлення .docx',
      'Внести ще одне',
    ]);
    await s.staffNoticeActions(hire)[0].run?.();
    expect(download).toHaveBeenCalledWith('api/change-notices/n1/docx', 'povidomlennia.docx');
    s.staffNoticeActions(hire)[1].run?.();
    expect(s.externalOpen()).toBe(true);
    expect(s.staffNoticeActions({ ...hire, notices: [] }).map((a) => a.label)).toEqual([
      'Внести № і дату',
    ]);
    expect(s.noticeActions(own).map((a) => a.label)).toEqual(['Повідомлення .docx']);
    const del = s.noticeActions(external);
    expect(del.map((a) => [a.label, a.danger])).toEqual([['Видалити', true]]);
  });

  it('без права редагувати — лише завантаження', () => {
    const { fixture } = render({}, authStub({ canEdit: () => false }));
    const s = internals<State>(fixture.componentInstance);
    expect(s.noticeActions(notice('n2', true))).toEqual([]);
    const hire = s.staffNotices().find((r) => r.key === 'HIRE')!;
    expect(s.staffNoticeActions(hire)).toEqual([]);
  });

  it('«не повідомляти» про зміну — позначено пропущеною', async () => {
    const { fixture } = render();
    await internals<State>(fixture.componentInstance).skipChange('c1');
    expect(employees['updateChange']).toHaveBeenCalledWith('c1', { skipped: true });
  });

  it('шапка веде до «Дані на дату»; запис історії змін — до своєї версії', () => {
    auditEntries = [
      {
        id: 'a2',
        action: 'UPDATE',
        actionLabel: 'Змінено дані',
        userName: 'Кадровик Вигаданий',
        createdAt: '2026-11-01T09:30:00Z',
        changes: [{ field: 'lastName', label: 'Прізвище', from: 'Вигаданий', to: 'Тестовий' }],
        versionId: 'v2',
        versionNumber: 2,
      },
      {
        id: 'a1',
        action: 'UPDATE',
        actionLabel: 'Змінено дані',
        userName: 'Кадровик Вигаданий',
        createdAt: '2026-09-01T09:30:00Z',
        changes: [],
      },
    ];
    const { fixture, el } = render();
    const links = () =>
      [...el.querySelectorAll<HTMLAnchorElement>('a')].map(
        (a) => `${a.textContent?.replace(/\s+/g, ' ').trim()} → ${a.getAttribute('href')}`,
      );
    expect(links()).toContain('Дані на дату → /employees/e1/history');
    internals<{ showAudit: { set(v: boolean): void } }>(fixture.componentInstance).showAudit.set(
      true,
    );
    fixture.detectChanges();
    const versionLinks = links().filter((l) => l.includes('Версія №'));
    expect(versionLinks).toEqual([
      'Версія № 2: відкрити, порівняти, повернути → /employees/e1/history?version=v2',
    ]);
  });
});

describe('EmployeeDetailComponent — закріплений транспорт (ВТО)', () => {
  const vehicle = (over: Record<string, unknown> = {}) => ({
    id: 'v1',
    legalEntityId: 'le1',
    brand: 'Вигадана Марка',
    plateNumber: 'ВС 0000 АА',
    driverEmployeeId: 'e1',
    disposedAt: null,
    ...over,
  });

  async function view(vehicles: object[] | number) {
    const r = render(
      { id: 'e1', isDriver: true } as Partial<EmployeeDetails>,
      authStub(),
      vehicles,
    );
    await r.fixture.whenStable();
    r.fixture.detectChanges();
    return r;
  }

  it('рядок «Закріплений транспорт» з посиланням на сторінку ВТО юрособи', async () => {
    const { el } = await view([vehicle()]);
    expect(el.textContent).toContain('Закріплений транспорт');
    const link = el.querySelector('a[href*="/vto/vehicles"]');
    expect(link?.textContent?.trim()).toBe('Вигадана Марка, ВС 0000 АА');
    expect(link?.getAttribute('href')).toContain('entity=le1');
  });

  it('чужий або знятий з обліку транспорт — рядка немає', async () => {
    const { el } = await view([
      vehicle({ driverEmployeeId: 'other' }),
      vehicle({ disposedAt: '2025-01-01' }),
    ]);
    expect(el.textContent).not.toContain('Закріплений транспорт');
  });

  it('помилка завантаження — мовчки, без тосту', async () => {
    const { el } = await view(403);
    expect(el.textContent).not.toContain('Закріплений транспорт');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
