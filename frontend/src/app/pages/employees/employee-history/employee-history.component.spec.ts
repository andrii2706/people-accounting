import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type {
  VersionCard,
  VersionSummary,
} from '../../../shared/interfaces/employee-version.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { EmployeeVersionsService } from '../../../shared/services/employee-versions.service';
import { todayIso } from '../../../shared/utils/date.utils';
import { authStub, internals, toastStub } from '../../../testing/fixtures.testing';
import { EmployeeHistoryComponent } from './employee-history.component';
import { RestoreDialogComponent } from './restore-dialog/restore-dialog.component';

/** Fictional versions of a fictional card. */
const summary = (over: Partial<VersionSummary> = {}): VersionSummary => ({
  id: 'v1',
  number: 1,
  source: 'CREATE',
  sourceLabel: 'Створено картку',
  effectiveDate: '2026-10-01',
  basis: '',
  reason: '',
  restoredFromNumber: null,
  changedFields: [],
  createdAt: '2026-10-01T08:00:00Z',
  createdByName: 'Кадровик Вигаданий',
  current: false,
  ...over,
});

const LATEST = summary({
  id: 'v2',
  number: 2,
  source: 'UPDATE',
  sourceLabel: 'Змінено дані',
  effectiveDate: '2026-11-01',
  changedFields: ['Прізвище', 'Телефон', 'Адреса реєстрації', 'Юридична особа'],
  createdAt: '2026-11-01T09:30:00Z',
  current: true,
});

const card = (over: Partial<VersionCard> = {}): VersionCard => ({
  employeeId: 'e1',
  fullName: 'Вигаданий Петро Іванович',
  version: summary(),
  asOf: '2026-10-15',
  exact: true,
  sections: [
    {
      title: 'Особисті дані',
      rows: [
        {
          field: 'lastName',
          label: 'Прізвище',
          value: 'Вигаданий',
          current: 'Тестовий',
          changed: true,
          restorable: true,
        },
        {
          field: 'firstName',
          label: 'Ім’я',
          value: 'Петро',
          current: 'Петро',
          changed: false,
          restorable: false,
        },
        {
          field: 'phone',
          label: 'Телефон',
          value: '',
          current: '+380501112233',
          changed: true,
          restorable: true,
        },
      ],
    },
    {
      title: 'Робота',
      rows: [
        {
          field: 'legalEntityId',
          label: 'Юридична особа',
          value: 'ТОВ «Вигадана»',
          current: 'ТОВ «Інша»',
          changed: true,
          restorable: false,
          lockedReason: 'Переведення виконує головний адміністратор',
        },
      ],
    },
  ],
  differences: 3,
  changes: [],
  previousNumber: null,
  ...over,
});

let toast: ReturnType<typeof toastStub>;
let restore: ReturnType<typeof vi.fn>;
let cardValue: WritableSignal<VersionCard | undefined>;
let cardError: WritableSignal<unknown>;
let cardQuery: (() => { employeeId: string; version?: string; date?: string } | undefined) | null;
let reloads: { card: ReturnType<typeof vi.fn>; versions: ReturnType<typeof vi.fn> };

function setup(auth = authStub()) {
  toast = toastStub();
  restore = vi.fn(async () => ({}));
  cardValue = signal<VersionCard | undefined>(card());
  cardError = signal<unknown>(undefined);
  cardQuery = null;
  reloads = { card: vi.fn(), versions: vi.fn() };
  const service = {
    restore,
    listResource: () => ({
      value: () => [LATEST, summary()],
      isLoading: () => false,
      reload: reloads.versions,
    }),
    cardResource: (query: typeof cardQuery) => {
      cardQuery = query;
      return {
        value: cardValue,
        hasValue: () => cardValue() !== undefined,
        error: cardError,
        isLoading: () => false,
        reload: reloads.card,
      };
    },
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: UiToastService, useValue: toast },
      { provide: EmployeeVersionsService, useValue: service },
    ],
  });
}

function render(inputs: { date?: string; version?: string } = { date: '2026-10-15' }) {
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EmployeeHistoryComponent);
  fixture.componentRef.setInput('id', 'e1');
  if (inputs.date) fixture.componentRef.setInput('date', inputs.date);
  if (inputs.version) fixture.componentRef.setInput('version', inputs.version);
  fixture.detectChanges();
  return { fixture, navigate, el: fixture.nativeElement as HTMLElement };
}

type PageState = {
  pickedDate: WritableSignal<string>;
  dateError: () => string;
  mode: WritableSignal<string>;
  showAsOf: () => void;
  restore: () => void;
  restored: () => Promise<void>;
  restoring: WritableSignal<VersionCard | null>;
  versionActions: (v: VersionSummary) => { label: string; run: () => void }[];
};

describe('EmployeeHistoryComponent — дані станом на дату', () => {
  it('банер «лише перегляд», відмінності виділено й поруч — що в картці зараз', () => {
    setup();
    const { el } = render();
    expect(cardQuery?.()).toEqual({ employeeId: 'e1', version: undefined, date: '2026-10-15' });
    const banner = el.querySelector('[data-testid="version-banner"]')!;
    expect(banner.textContent).toContain('Дані станом на 15.10.2026 — лише перегляд');
    expect(banner.textContent).toContain('Версія № 1');
    expect(banner.textContent).toContain('відрізняється полів: 3');
    expect(el.querySelector('h1')?.textContent).toContain('Вигаданий Петро Іванович');

    const changed = [...el.querySelectorAll('[data-changed]')];
    expect(changed.map((r) => r.getAttribute('data-changed'))).toEqual([
      'lastName',
      'phone',
      'legalEntityId',
    ]);
    expect(changed[0]?.textContent).toContain('Вигаданий');
    expect(changed[0]?.textContent).toContain('Зараз у картці:');
    expect(changed[0]?.textContent).toContain('Тестовий');
    // nothing here edits the card
    expect(el.querySelector('dl input, dl textarea')).toBeNull();
  });

  it('«Лише відмінності» ховає незмінені поля', () => {
    setup();
    const { fixture, el } = render();
    expect(el.textContent).toContain('Ім’я');
    internals<PageState>(fixture.componentInstance).mode.set('diff');
    fixture.detectChanges();
    expect([...el.querySelectorAll('dt')].map((d) => d.textContent?.trim())).toEqual([
      'Прізвище',
      'Телефон',
      'Юридична особа',
    ]);
  });

  it('обрана дата веде на ту саму сторінку з ?date=; майбутня дата — підказка, без переходу', () => {
    setup();
    const { fixture, navigate, el } = render();
    const s = internals<PageState>(fixture.componentInstance);
    expect(s.pickedDate()).toBe('2026-10-15');
    s.pickedDate.set('2026-09-01');
    s.showAsOf();
    expect(navigate).toHaveBeenCalledWith(['/employees', 'e1', 'history'], {
      queryParams: { date: '2026-09-01' },
    });
    navigate.mockClear();
    s.pickedDate.set('2099-01-01');
    fixture.detectChanges();
    expect(s.dateError()).toContain('Дата ще не настала');
    expect(el.querySelector('#as-of-hint')?.textContent).toContain('Дата ще не настала');
    s.showAsOf();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('без дати й версії — дані на сьогодні; дата з майбутнього в адресі не запитується', () => {
    setup();
    render({});
    expect(cardQuery?.()).toEqual({ employeeId: 'e1', version: undefined, date: todayIso() });
    TestBed.resetTestingModule();
    setup();
    render({ date: '2099-01-01' });
    expect(cardQuery?.()?.date).toBe(todayIso());
  });

  it('версія з «Історії змін»: таблиця «було → стало»', () => {
    setup();
    cardValue.set(
      card({
        asOf: null,
        version: LATEST,
        differences: 0,
        previousNumber: 1,
        changes: [{ field: 'lastName', label: 'Прізвище', from: 'Вигаданий', to: 'Тестовий' }],
        sections: [
          {
            title: 'Особисті дані',
            rows: [
              {
                field: 'lastName',
                label: 'Прізвище',
                value: 'Тестовий',
                current: 'Тестовий',
                changed: false,
                restorable: false,
              },
            ],
          },
        ],
      }),
    );
    const { el } = render({ version: 'v2' });
    expect(cardQuery?.()).toEqual({ employeeId: 'e1', version: 'v2', date: undefined });
    const table = el.querySelector('[data-testid="version-changes"]')!;
    expect(table.textContent).toContain('Порівняно з версією № 1');
    expect([...table.querySelectorAll('tbody td')].map((td) => td.textContent?.trim())).toEqual([
      'Прізвище',
      'Вигаданий',
      'Тестовий',
    ]);
    const banner = el.querySelector('[data-testid="version-banner"]')!;
    expect(banner.textContent).toContain('Версія № 2 — лише перегляд');
    expect(banner.textContent).toContain('збігаються з поточною карткою');
    // nothing differs — nothing to restore
    expect(banner.textContent).not.toContain('Повернути ці дані');
  });

  it('збережені версії: найновіша зверху, відкрита позначена, дії — в меню', () => {
    setup();
    const { fixture, navigate, el } = render();
    const items = [...el.querySelectorAll('aside li')];
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('№ 2');
    expect(items[0]?.textContent).toContain('поточні дані');
    expect(items[0]?.textContent).toContain('Змінено: Прізвище, Телефон, Адреса реєстрації і ще 1');
    expect(items[1]?.getAttribute('aria-current')).toBe('true');
    expect(el.querySelectorAll('aside ui-menu')).toHaveLength(2);

    const s = internals<PageState>(fixture.componentInstance);
    expect(s.versionActions(LATEST).map((a) => a.label)).toEqual(['Відкрити й порівняти']);
    const actions = s.versionActions(summary());
    expect(actions.map((a) => a.label)).toEqual(['Відкрити й порівняти', 'Повернути ці дані…']);
    actions[0]?.run();
    expect(navigate).toHaveBeenCalledWith(['/employees', 'e1', 'history'], {
      queryParams: { version: 'v1' },
    });
    // «Повернути ці дані…» of the version on the screen opens the window at once
    actions[1]?.run();
    fixture.detectChanges();
    expect(s.restoring()?.version.id).toBe('v1');
  });

  it('без права редагувати — лише перегляд: жодної кнопки повернення', () => {
    setup(authStub({ canEdit: () => false }));
    const { fixture, el } = render();
    expect(el.textContent).not.toContain('Повернути ці дані');
    const s = internals<PageState>(fixture.componentInstance);
    expect(s.versionActions(summary()).map((a) => a.label)).toEqual(['Відкрити й порівняти']);
  });

  it('помилка завантаження — повідомлення замість картки', () => {
    setup();
    cardValue.set(undefined);
    cardError.set(new Error('offline'));
    const { el } = render();
    expect(el.querySelector('ui-alert')?.textContent).toContain('Не вдалося завантажити');
    expect(el.querySelector('[data-testid="version-banner"]')).toBeNull();
  });

  it('після повернення: перелік версій оновлено, сторінка показує сьогоднішні дані', async () => {
    setup();
    const { fixture, navigate } = render();
    const s = internals<PageState>(fixture.componentInstance);
    s.restore();
    expect(s.restoring()?.version.number).toBe(1);
    await s.restored();
    expect(s.restoring()).toBeNull();
    expect(reloads.versions).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/employees', 'e1', 'history']);
  });
});

describe('RestoreDialogComponent — повернути попередні дані', () => {
  type DialogState = {
    selected: WritableSignal<ReadonlySet<string>>;
    model: WritableSignal<{
      reason: string;
      effectiveDate: string;
      basis: string;
      notify: boolean;
    }>;
    notice: () => boolean;
    error: () => string;
    toggle: (field: string, on: boolean) => void;
    toggleAll: (on: boolean) => void;
    save: (e: Event) => Promise<void>;
  };
  const submitEvent = () => new Event('submit', { cancelable: true });

  function open(value: VersionCard = card()) {
    const fixture = TestBed.createComponent(RestoreDialogComponent);
    fixture.componentRef.setInput('card', value);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    const restored = vi.fn();
    fixture.componentInstance.restored.subscribe(restored);
    return {
      fixture,
      restored,
      el: fixture.nativeElement as HTMLElement,
      s: internals<DialogState>(fixture.componentInstance),
    };
  }

  it('відкривається з усіма відмінними полями: що можна повернути — позначено, решта — з поясненням', () => {
    setup();
    const { el, s } = open();
    expect([...s.selected()]).toEqual(['lastName', 'phone']);
    const items = [...el.querySelectorAll('fieldset li')];
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toContain('Прізвище');
    expect(items[0]?.textContent).toContain('Тестовий');
    expect(items[0]?.textContent).toContain('Вигаданий');
    expect(items[1]?.textContent).toContain('порожньо');
    const locked = items[2]!;
    expect(locked.querySelector('input')?.disabled).toBe(true);
    expect(locked.textContent).toContain('Переведення виконує головний адміністратор');
    expect(el.textContent).toContain('нічого не видаляється');
    expect(el.textContent).toContain('Повернути всі дані');
  });

  it('причина обов’язкова: без неї запит не йде', async () => {
    setup();
    const { fixture, s, el } = open();
    await s.save(submitEvent());
    fixture.detectChanges();
    expect(restore).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Вкажіть причину повернення');
    s.model.update((m) => ({ ...m, reason: '   ' }));
    await s.save(submitEvent());
    expect(restore).not.toHaveBeenCalled();
  });

  it('повернення всієї картки: поля, причина, дата й підстава для ТЦК', async () => {
    setup();
    const { fixture, s, el, restored } = open();
    expect(s.notice()).toBe(true);
    expect(el.textContent).toContain('Зміна облікових даних — у чергу для ТЦК');
    s.model.update((m) => ({
      ...m,
      reason: ' Помилково змінили прізвище ',
      effectiveDate: '2026-11-20',
      basis: 'службова записка № 3',
    }));
    fixture.detectChanges();
    await s.save(submitEvent());
    expect(restore).toHaveBeenCalledWith('e1', 'v1', {
      fields: ['lastName', 'phone'],
      reason: 'Помилково змінили прізвище',
      changeMeta: { effectiveDate: '2026-11-20', basis: 'службова записка № 3', notify: true },
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('створено нову версію'));
    expect(restored).toHaveBeenCalled();
  });

  it('лише обрані поля: телефон — без дати й підстави для ТЦК', async () => {
    setup();
    const { fixture, s, el } = open();
    s.toggle('lastName', false);
    s.model.update((m) => ({ ...m, reason: 'Повернути телефон' }));
    fixture.detectChanges();
    expect(s.notice()).toBe(false);
    expect(el.textContent).not.toContain('у чергу для ТЦК');
    expect(el.textContent).toContain('Повернути обрані поля');
    await s.save(submitEvent());
    expect(restore).toHaveBeenCalledWith('e1', 'v1', {
      fields: ['phone'],
      reason: 'Повернути телефон',
    });
  });

  it('нічого не обрано — підказка, запит не йде', async () => {
    setup();
    const { s } = open();
    s.toggleAll(false);
    s.model.update((m) => ({ ...m, reason: 'Причина' }));
    await s.save(submitEvent());
    expect(restore).not.toHaveBeenCalled();
    expect(s.error()).toContain('Оберіть хоча б одне поле');
    s.toggleAll(true);
    expect([...s.selected()]).toEqual(['lastName', 'phone']);
  });

  it('відмова сервера (правило картки, зайнятий РНОКПП) лишається у вікні', async () => {
    setup();
    const { fixture, s, el, restored } = open();
    const { HttpErrorResponse } = await import('@angular/common/http');
    restore.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 409,
        error: {
          message: 'Не можна повернути РНОКПП: зараз він записаний у картці іншого працівника',
        },
      }),
    );
    s.model.update((m) => ({ ...m, reason: 'Причина' }));
    await s.save(submitEvent());
    fixture.detectChanges();
    expect(el.querySelector('ui-alert')?.textContent).toContain('Не можна повернути РНОКПП');
    expect(restored).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
