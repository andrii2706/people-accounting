import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type { VtoSettingsView } from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, toastStub } from '../../../testing/fixtures.testing';
import { EquipmentComponent } from './equipment.component';

const url = 'api/legal-entities/le1/vto/settings';

const loaded: VtoSettingsView = {
  legalEntityId: 'le1',
  tckId: 't1',
  ownershipForm: 'приватна власність',
  garageLocation: 'м. Тестове, гараж 3',
  contacts: [
    {
      role: 'HEAD',
      position: 'Директор',
      fullName: 'Вигаданий Іван Петрович',
      officePhone: '+380320000000',
      address: 'м. Тестове, вул. Умовна, 1',
      mobilePhone: '+380670000000',
    },
  ],
  alertPhone: '+380670000001',
  containers: {
    available: {
      barrels100to150: 1,
      barrels200to250: 2,
      barrels300to350: 0,
      barrels400to500: 0,
      canisters: 4,
      handPumps: 1,
    },
    assigned: {
      barrels100to150: 0,
      barrels200to250: 1,
      barrels300to350: 0,
      barrels400to500: 0,
      canisters: 2,
      handPumps: 0,
    },
  },
  repairs: [
    {
      specialization: 'ремонт вантажних автомобілів',
      vehiclesCapital: 0,
      vehiclesMedium: 6,
      engines: 2,
      units: 4,
      tires: 40,
      repairPlaces: 2,
    },
  ],
  defaults: { tck: true, headContact: true },
};

interface Page {
  model: { update(f: (m: Record<string, unknown>) => unknown): void };
  addRepair(): void;
  repairActions(): { label: string; run?: () => unknown }[][];
}

async function render(entityId: string | null = 'le1') {
  const toast = toastStub();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: authStub() },
      { provide: DictionariesService, useValue: dictionariesStub() },
      { provide: UiToastService, useValue: toast },
    ],
  });
  const fixture = TestBed.createComponent(EquipmentComponent);
  fixture.componentRef.setInput('entity', { entityId });
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  if (entityId) {
    http.expectOne(url).flush(loaded);
    await fixture.whenStable();
    fixture.detectChanges();
  }
  return {
    fixture,
    el: fixture.nativeElement as HTMLElement,
    http,
    toast,
    page: fixture.componentInstance as unknown as Page,
  };
}

describe('EquipmentComponent — «Тара та ремонт»', () => {
  it('«усього» бочок рахується з чотирьох колонок (каністри й насоси — ні)', async () => {
    const { el, page, fixture } = await render();
    const totals = [...el.querySelectorAll('tbody td.tabular-nums')].map((td) =>
      td.textContent?.trim(),
    );
    expect(totals.slice(0, 2)).toEqual(['3', '1']);
    page.model.update((m) => ({
      ...m,
      available: { ...(m['available'] as object), barrels400to500: '10', canisters: '99' },
    }));
    fixture.detectChanges();
    expect(el.querySelector('tbody td.tabular-nums')?.textContent?.trim()).toBe('13');
  });

  it('збереження шле лише тару й ремонт; порожні числа → 0; підставлені ТЦК і директор не надсилаються', async () => {
    const { fixture, el, http, page, toast } = await render();
    page.model.update((m) => ({
      ...m,
      available: { ...(m['available'] as object), barrels100to150: '', handPumps: ' ' },
    }));
    page.addRepair();
    fixture.detectChanges();
    expect(el.querySelectorAll('.card tbody tr').length).toBeGreaterThan(2);
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    const req = http.expectOne((r) => r.url === url && r.method === 'PUT');
    expect(req.request.body).toEqual({
      containers: {
        available: { ...loaded.containers.available, barrels100to150: 0, handPumps: 0 },
        assigned: loaded.containers.assigned,
      },
      repairs: [
        loaded.repairs[0],
        {
          specialization: '',
          vehiclesCapital: 0,
          vehiclesMedium: 0,
          engines: 0,
          units: 0,
          tires: 0,
          repairPlaces: 0,
        },
      ],
    });
    req.flush(loaded);
    // saved: a toast, then the page reloads what the server holds
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    await vi.waitFor(() => http.expectOne(url).flush(loaded));
  });

  it('«Видалити» в ⋯ прибирає рядок ремонту', async () => {
    const { fixture, el, page } = await render();
    expect(el.textContent).toContain('Додати рядок');
    page
      .repairActions()[0]
      .find((a) => a.label === 'Видалити')
      ?.run?.();
    fixture.detectChanges();
    expect(el.textContent).toContain('ремонтної бази підприємство не має');
  });

  it('не число — повідомлення під полем, PUT не йде', async () => {
    const { fixture, el, http, page } = await render();
    page.model.update((m) => ({
      ...m,
      assigned: { ...(m['assigned'] as object), canisters: 'abc' },
    }));
    fixture.detectChanges();
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'PUT');
    const cell = el.querySelector('input[aria-label="Призначено, каністри"]')?.closest('td');
    expect(cell?.textContent).toContain('Ціле число від 0 до 100000');
  });

  it('від’ємне число в «Наявність» — повідомлення під полем', async () => {
    const { fixture, el, http, page } = await render();
    page.model.update((m) => ({
      ...m,
      available: { ...(m['available'] as object), barrels200to250: '-1' },
    }));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'PUT');
    const cell = el.querySelector('input[aria-label="Наявність, 200–250 л"]')?.closest('td');
    expect(cell?.textContent).toContain('Ціле число від 0 до 100000');
  });

  it('без юрособи — прохання обрати її, запитів немає', async () => {
    const { el, http } = await render(null);
    expect(el.textContent).toContain('Оберіть юридичну особу');
    http.expectNone((r) => r.url.includes('/vto/'));
  });
  it('порожній id юрособи — як без неї: запитів немає', async () => {
    const { el, http } = await render('');
    expect(el.textContent).toContain('Оберіть юридичну особу');
    http.expectNone((r) => r.url.includes('/vto/'));
  });
});
