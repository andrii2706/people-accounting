import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { UiConfirmService, UiToastService } from '@mr/ui';
import { VtoService } from '../../../shared/services/vto.service';
import type {
  VtoDeadlineView,
  VtoDriverView,
  VtoVehicleView,
} from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, toastStub } from '../../../testing/fixtures.testing';
import { todayIso } from '../../../shared/utils/date.utils';
import { VehiclesComponent } from './vehicles.component';

const base = 'api/legal-entities/le1/vto';

const vehicle = (over: Partial<VtoVehicleView> = {}): VtoVehicleView => ({
  id: 'v1',
  legalEntityId: 'le1',
  type: 'Вантажний автомобіль',
  brand: 'Вигадана Модель',
  plateNumber: 'ВС1234АА',
  technicalCondition: 'справний',
  manufactureYear: 2019,
  residualValue: 412.5,
  acquiredAt: null,
  disposedAt: null,
  disposalBasis: null,
  disposedTo: '',
  disposalNotice: null,
  disposalNoticeDue: null,
  driverEmployeeId: 'e1',
  driverName: 'Вигаданий Петро Іванович',
  notes: '',
  ...over,
});

const DRIVERS: VtoDriverView[] = [
  {
    id: 'e1',
    fullName: 'Вигаданий Петро Іванович',
    rank: 'солдат',
    vos: '837037',
    liable: true,
    vehicleIds: ['v1'],
  },
  { id: 'e2', fullName: 'Умовна Ірина Петрівна', rank: '', vos: '', liable: false, vehicleIds: [] },
];

const DEADLINE: VtoDeadlineView = {
  from: '2026-07-01',
  to: '2026-12-31',
  deadline: '2026-12-20',
  submitBy: '2026-12-18',
  daysLeft: 8,
  sent: false,
  lastLetter: null,
};

async function render(
  vehicles: VtoVehicleView[],
  entityId: string | null = 'le1',
  drivers = DRIVERS,
) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: authStub() },
      { provide: DictionariesService, useValue: dictionariesStub() },
      { provide: UiToastService, useValue: toastStub() },
      { provide: UiConfirmService, useValue: { confirm: vi.fn(async () => true) } },
    ],
  });
  const fixture = TestBed.createComponent(VehiclesComponent);
  fixture.componentRef.setInput('entity', { entityId });
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  if (entityId) {
    http.expectOne(`${base}/vehicles`).flush(vehicles);
    http.expectOne(`${base}/drivers`).flush(drivers);
    http.expectOne(`${base}/deadline`).flush(DEADLINE);
    await fixture.whenStable();
    fixture.detectChanges();
  }
  return { fixture, el: fixture.nativeElement as HTMLElement, http };
}

describe('VehiclesComponent — «Транспорт і техніка»', () => {
  it('рядки таблиці, працівник-посилання з даними водія та мітка «не позначений водієм»', async () => {
    const { el, http } = await render([
      vehicle(),
      vehicle({
        id: 'v2',
        brand: 'Причіп-1',
        plateNumber: '',
        driverEmployeeId: 'e9',
        driverName: 'Колишній Водій',
      }),
    ]);
    const rows = [...el.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('ВС1234АА');
    expect(rows[0].textContent).toContain('412,5');
    expect(rows[0].textContent).toContain('солдат · ВОС 837037 · військовозобов’язаний');
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('/employees/e1');
    expect(rows[1].textContent).toContain('Колишній Водій');
    expect(rows[1].textContent).toContain('не позначений водієм');
    // cards come from the drivers
    const cards = [...el.querySelectorAll('.grid .card p.text-2xl')].map((p) =>
      p.textContent?.trim(),
    );
    expect(cards).toEqual(['2', '1', '1']);
    expect(el.textContent).toContain('Відомість ВТО до 20.12.2026 ще не подано');
    http.verify();
  });

  it('зняті з обліку приховані, поки не позначено прапорець', async () => {
    const { fixture, el } = await render([
      vehicle(),
      vehicle({ id: 'v3', disposedAt: '2026-10-01' }),
    ]);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(el.textContent).toContain('Показати зняті з обліку (1)');
    (
      fixture.componentInstance as unknown as { showDisposed: { set(v: boolean): void } }
    ).showDisposed.set(true);
    fixture.detectChanges();
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(el.textContent).toContain('знято з обліку 01.10.2026');
  });

  it('«Додати транспорт» відкриває діалог', async () => {
    const { fixture, el } = await render([vehicle()]);
    expect(el.querySelector('app-vehicle-dialog dialog[open]')).toBeNull();
    const add = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Додати транспорт'),
    );
    add?.click();
    fixture.detectChanges();
    expect(el.querySelector('app-vehicle-dialog')?.textContent).toContain('Транспорт: додати');
    expect((el.querySelector('app-vehicle-dialog dialog') as HTMLDialogElement | null)?.open).toBe(
      true,
    );
  });

  it('порожній стан: відомість буде «нульовою»', async () => {
    const { el } = await render([]);
    expect(el.textContent).toContain('Транспорту ще немає — відомість буде «нульовою»');
    expect(el.querySelector('table')).toBeNull();
  });

  it('без юрособи — прохання обрати її, запитів немає', async () => {
    const { el, http } = await render([], null);
    expect(el.textContent).toContain('Оберіть юридичну особу');
    http.expectNone((r) => r.url.includes('/vto/'));
  });

  it('порожній id юрособи — як без неї: запитів немає', async () => {
    const { el, http } = await render([], '');
    expect(el.textContent).toContain('Оберіть юридичну особу');
    http.expectNone((r) => r.url.includes('/vto/'));
  });

  it('«Зняти з обліку»: дата, підстава і кому → updateVehicle', async () => {
    const { fixture, el } = await render([vehicle()]);
    const service = TestBed.inject(VtoService);
    const update = vi.spyOn(service, 'updateVehicle').mockResolvedValue(vehicle());
    const page = fixture.componentInstance as unknown as {
      rows(): { actions: { label: string; run?: () => unknown }[] }[];
      disposeDate: { set(v: string): void };
      disposeBasis: { set(v: string): void };
      disposeTo: { set(v: string): void };
      dispose(): Promise<void>;
    };
    page
      .rows()[0]
      .actions.find((a) => a.label === 'Зняти з обліку')
      ?.run?.();
    page.disposeDate.set('2026-12-10');
    fixture.detectChanges();
    expect(el.textContent).toContain('Дата зняття з обліку');
    expect(el.textContent).toContain('Підстава');
    expect(el.textContent).toContain('Кому передано');
    await page.dispose();
    expect(update).toHaveBeenLastCalledWith('le1', 'v1', {
      disposedAt: '2026-12-10',
      disposalBasis: null,
      disposedTo: '',
    });
    page
      .rows()[0]
      .actions.find((a) => a.label === 'Зняти з обліку')
      ?.run?.();
    page.disposeBasis.set('SOLD');
    page.disposeTo.set('  ТОВ «Покупець», код 87654321 ');
    await page.dispose();
    expect(update).toHaveBeenLastCalledWith('le1', 'v1', {
      disposedAt: todayIso(),
      disposalBasis: 'SOLD',
      disposedTo: 'ТОВ «Покупець», код 87654321',
    });
  });

  it('«Видалити»: після підтвердження — deleteVehicle', async () => {
    const { fixture } = await render([vehicle()]);
    const remove = vi.spyOn(TestBed.inject(VtoService), 'deleteVehicle').mockResolvedValue();
    const page = fixture.componentInstance as unknown as {
      rows(): { actions: { label: string; run?: () => unknown }[] }[];
    };
    await page
      .rows()[0]
      .actions.find((a) => a.label === 'Видалити')
      ?.run?.();
    expect(TestBed.inject(UiConfirmService).confirm).toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('le1', 'v1');
  });
});

describe('VehiclesComponent — повідомлення ТЦК про відчуження (п. 15, 7 днів)', () => {
  const sold = (over: Partial<VtoVehicleView> = {}) =>
    vehicle({
      id: 'v3',
      disposedAt: '2026-12-10',
      disposalBasis: 'SOLD',
      disposalNoticeDue: '2999-12-17',
      ...over,
    });

  it('банер: скільки не повідомлено і строк; рядок — мітка; надіслане — без банера', async () => {
    const { fixture, el } = await render([vehicle(), sold()]);
    const banner = el.querySelector('[data-testid="disposal-banner"]');
    expect(banner?.textContent).toContain('Повідомте ТЦК про відчуження транспорту: 1 од.');
    expect(banner?.textContent).toContain('п. 15 Положення про військово-транспортний обов’язок');
    expect(banner?.textContent).toContain('до 17.12.2999');
    (
      fixture.componentInstance as unknown as { showDisposed: { set(v: boolean): void } }
    ).showDisposed.set(true);
    fixture.detectChanges();
    expect(el.querySelectorAll('tbody tr')[1].textContent).toContain(
      'Не повідомлено ТЦК · до 17.12.2999',
    );
    TestBed.resetTestingModule();
    const sent = await render([
      sold({
        disposalNotice: { id: 'l1', number: 'ВО-5', date: '2026-12-11', status: 'SENT' },
        disposalNoticeDue: null,
      }),
    ]);
    expect(sent.el.querySelector('[data-testid="disposal-banner"]')).toBeNull();
  });

  it('«Сформувати повідомлення ТЦК» — для всіх без листа одним листом, далі сторінка листа', async () => {
    const { el, fixture } = await render([
      sold(),
      sold({ id: 'v4', plateNumber: 'ВС0004АА' }),
      sold({
        id: 'v5',
        disposalNotice: { id: 'l9', number: 'ВО-9', date: '2026-12-11', status: 'DRAFT' },
      }),
    ]);
    const create = vi
      .spyOn(TestBed.inject(VtoService), 'createDisposalLetter')
      .mockResolvedValue({ id: 'new1' } as never);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const button = [...el.querySelectorAll('[data-testid="disposal-banner"] button')].find((b) =>
      b.textContent?.includes('Сформувати повідомлення ТЦК (2)'),
    ) as HTMLButtonElement;
    button.click();
    await fixture.whenStable();
    expect(create).toHaveBeenCalledWith({ legalEntityId: 'le1', vehicleIds: ['v3', 'v4'] });
    expect(navigate).toHaveBeenCalledWith(['/letters', 'new1']);
  });

  it('дії рядка: без листа — сформувати; з листом — відкрити його', async () => {
    const { fixture } = await render([
      sold(),
      sold({
        id: 'v5',
        disposalNotice: { id: 'l9', number: 'ВО-9', date: '2026-12-11', status: 'DRAFT' },
      }),
    ]);
    const create = vi
      .spyOn(TestBed.inject(VtoService), 'createDisposalLetter')
      .mockResolvedValue({ id: 'new2' } as never);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const page = fixture.componentInstance as unknown as {
      showDisposed: { set(v: boolean): void };
      rows(): { vehicle: VtoVehicleView; actions: { label: string; run?: () => unknown }[] }[];
    };
    page.showDisposed.set(true);
    const [first, second] = page.rows();
    expect(first.actions.map((a) => a.label)).toContain('Підстава і кому передано');
    await first.actions.find((a) => a.label === 'Сформувати повідомлення ТЦК')?.run?.();
    expect(create).toHaveBeenCalledWith({ legalEntityId: 'le1', vehicleIds: ['v3'] });
    expect(navigate).toHaveBeenCalledWith(['/letters', 'new2']);
    expect(second.actions.map((a) => a.label)).not.toContain('Сформувати повідомлення ТЦК');
    second.actions.find((a) => a.label === 'Відкрити повідомлення № ВО-9')?.run?.();
    expect(navigate).toHaveBeenLastCalledWith(['/letters', 'l9']);
  });
});
