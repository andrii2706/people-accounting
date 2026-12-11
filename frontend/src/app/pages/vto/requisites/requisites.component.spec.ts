import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type { VtoSettingsView } from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, toastStub } from '../../../testing/fixtures.testing';
import { RequisitesComponent } from './requisites.component';

const url = 'api/legal-entities/le1/vto/settings';

const settings = (over: Partial<VtoSettingsView> = {}): VtoSettingsView => ({
  legalEntityId: 'le1',
  tckId: 't1',
  ownershipForm: 'приватна власність',
  garageLocation: '',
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
  defaults: { tck: false, headContact: false },
  ...over,
});

async function render(entityId: string | null = 'le1', loaded = settings()) {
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
  const fixture = TestBed.createComponent(RequisitesComponent);
  fixture.componentRef.setInput('entity', { entityId });
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  if (entityId) {
    http.expectOne(url).flush(loaded);
    await fixture.whenStable();
    fixture.detectChanges();
  }
  return { fixture, el: fixture.nativeElement as HTMLElement, http, toast };
}

describe('RequisitesComponent — «Реквізити відомості»', () => {
  it('форма заповнена з сервера; усі три керівники в рядках, відсутні — порожні', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Реквізити відомості');
    expect(el.textContent).toContain('Керівники (розділ 4 відомості)');
    const rows = el.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect((rows[0].querySelector('input') as HTMLInputElement).value).toBe('Директор');
    expect((rows[1].querySelector('input') as HTMLInputElement).value).toBe('Головний інженер');
    expect((rows[2].querySelector('input') as HTMLInputElement).value).toBe(
      'Начальник відділу кадрів',
    );
    expect(el.textContent).toContain('Зберегти реквізити');
  });

  it('збереження шле лише реквізити — тару й ремонт сервер лишає як збережено', async () => {
    const loaded = settings();
    const { fixture, el, http, toast } = await render('le1', loaded);
    const page = fixture.componentInstance as unknown as {
      model: { update(f: (m: { garageLocation: string }) => unknown): void };
    };
    page.model.update((m) => ({ ...m, garageLocation: '  м. Тестове, гараж 3 ' }));
    fixture.detectChanges();
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    const req = http.expectOne((r) => r.url === url && r.method === 'PUT');
    expect(req.request.body).toEqual({
      tckId: 't1',
      ownershipForm: 'приватна власність',
      garageLocation: 'м. Тестове, гараж 3',
      alertPhone: '+380670000001',
      contacts: [
        {
          role: 'HEAD',
          position: 'Директор',
          fullName: 'Вигаданий Іван Петрович',
          officePhone: '+380320000000',
          address: 'м. Тестове, вул. Умовна, 1',
          mobilePhone: '+380670000000',
        },
        {
          role: 'DEPUTY',
          position: 'Головний інженер',
          fullName: '',
          officePhone: '',
          address: '',
          mobilePhone: '',
        },
        {
          role: 'HR',
          position: 'Начальник відділу кадрів',
          fullName: '',
          officePhone: '',
          address: '',
          mobilePhone: '',
        },
      ],
    });
    expect(req.request.body).not.toHaveProperty('containers');
    expect(req.request.body).not.toHaveProperty('repairs');
    req.flush(loaded);
    // saved: a toast, then the page reloads what the server holds
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Реквізити збережено'));
    await vi.waitFor(() => http.expectOne(url).flush(loaded));
  });

  it('без форми власності не зберігається: пункт 2 відомості не лишається порожнім', async () => {
    const { fixture, el, http } = await render('le1', settings({ ownershipForm: '' }));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'PUT');
    expect(el.textContent).toContain('Оберіть форму власності');
  });

  it('помилка поля з сервера лягає під поле, форма не закривається', async () => {
    const { fixture, el, http } = await render();
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    http
      .expectOne((r) => r.method === 'PUT')
      .flush(
        {
          message: 'Validation failed',
          errors: [{ field: 'garageLocation', message: 'Задовге місце' }],
          statusCode: 400,
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('form')).not.toBeNull();
    const page = fixture.componentInstance as unknown as {
      form: { garageLocation(): { errors(): unknown[] } };
    };
    // the submit action returns the field errors after the response is handled
    await vi.waitFor(() => expect(page.form.garageLocation().errors()).toHaveLength(1));
    fixture.detectChanges();
    const field = el.querySelector('input[placeholder="відсутній"]')?.closest('ui-form-field');
    expect(field?.textContent).toContain('Задовге місце');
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

  it('підставлені сервером ТЦК і директор позначено «підставлено автоматично»; інший ТЦК — позначки немає', async () => {
    const { fixture, el } = await render(
      'le1',
      settings({ defaults: { tck: true, headContact: true } }),
    );
    const tckField = el.querySelector('ui-select')?.closest('ui-form-field');
    expect(tckField?.textContent).toContain('Підставлено автоматично');
    const headRow = el.querySelectorAll('tbody tr')[0];
    expect(headRow.textContent).toContain('Підставлено автоматично');
    expect(el.querySelectorAll('tbody tr')[1].textContent).not.toContain('Підставлено автоматично');
    expect(el.textContent).toContain('Директора підставлено з реквізитів юридичної особи');

    const page = fixture.componentInstance as unknown as {
      model: { update(f: (m: { tckId: string }) => unknown): void };
    };
    page.model.update((m) => ({ ...m, tckId: 't2' }));
    fixture.detectChanges();
    expect(el.querySelector('ui-select')?.closest('ui-form-field')?.textContent).not.toContain(
      'Підставлено автоматично',
    );
  });

  it('збережені ТЦК і директор — без позначок', async () => {
    const { el } = await render();
    expect(el.textContent).not.toContain('Підставлено автоматично');
    expect(el.textContent).not.toContain('Директора підставлено');
  });
});
