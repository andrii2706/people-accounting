import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UiToastService } from '@mr/ui';
import { VtoService } from '../../../shared/services/vto.service';
import { toastStub } from '../../../testing/fixtures.testing';
import { VehicleDialogComponent } from './vehicle-dialog.component';

const DRIVERS = [
  {
    id: 'e1',
    fullName: 'Вигаданий Петро Іванович',
    rank: 'солдат',
    vos: '837037',
    liable: true,
    vehicleIds: [],
  },
];

function open(vto: object) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: VtoService, useValue: vto },
      { provide: UiToastService, useValue: toastStub() },
    ],
  });
  const fixture = TestBed.createComponent(VehicleDialogComponent);
  fixture.componentRef.setInput('entityId', 'le1');
  fixture.componentRef.setInput('drivers', DRIVERS);
  fixture.componentRef.setInput('open', true);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const type = (placeholder: string, value: string) => {
    const input = el.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const submit = async () => {
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, el, type, submit };
}

describe('VehicleDialogComponent', () => {
  it('409 за держномер показується біля поля, діалог не закривається', async () => {
    const createVehicle = vi.fn().mockRejectedValue(
      new HttpErrorResponse({
        status: 409,
        error: { statusCode: 409, message: 'Транспортний засіб з таким номерним знаком уже є' },
      }),
    );
    const { fixture, el, type, submit } = open({ createVehicle });
    const closed = vi.fn();
    const saved = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    fixture.componentInstance.saved.subscribe(saved);
    type('Оберіть зі списку або впишіть свій', 'Причіп');
    const brand = [...el.querySelectorAll('ui-form-field')]
      .find((f) => f.textContent?.includes('Марка, модель'))
      ?.querySelector('input') as HTMLInputElement;
    brand.value = 'Кремень';
    brand.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    type('ВС 1234 АА', 'вс1234аа');
    await submit();
    expect(createVehicle).toHaveBeenCalledWith(
      'le1',
      expect.objectContaining({ type: 'Причіп', brand: 'Кремень', plateNumber: 'вс1234аа' }),
    );
    const plateField = [...el.querySelectorAll('ui-form-field')].find((f) =>
      f.textContent?.includes('Державний номер'),
    );
    expect(plateField?.textContent).toContain('Транспортний засіб з таким номерним знаком уже є');
    // and nowhere else
    const others = [...el.querySelectorAll('ui-form-field')].filter((f) => f !== plateField);
    expect(others.some((f) => f.textContent?.includes('уже є'))).toBe(false);
    expect(closed).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
  });

  it('без типу й марки запит не йде, біля полів — підказки', async () => {
    const createVehicle = vi.fn();
    const { el, submit } = open({ createVehicle });
    await submit();
    expect(createVehicle).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Вкажіть тип транспортного засобу');
    expect(el.textContent).toContain('Вкажіть марку');
  });
});
