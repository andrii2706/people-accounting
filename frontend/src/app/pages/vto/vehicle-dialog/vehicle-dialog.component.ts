import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { form, FormField, maxLength, required, submit, validate } from '@angular/forms/signals';
import {
  type SelectOption,
  UiButtonComponent,
  UiDateInputComponent,
  UiFormFieldComponent,
  UiModalComponent,
  UiSelectComponent,
  UiSuggestInputComponent,
  UiToastService,
} from '@mr/ui';
import { VTO_CONDITIONS, VTO_VEHICLE_TYPES } from '../../../shared/constants/vto.constants';
import type { VtoDriverView, VtoVehicleView } from '../../../shared/interfaces/vto.interface';
import { VtoService } from '../../../shared/services/vto.service';
import {
  apiErrorMessage,
  apiErrorStatus,
  formSubmitErrors,
} from '../../../shared/utils/api-error.utils';
import {
  emptyVehicleForm,
  parseDecimal,
  vehicleFormToInput,
  vehicleToForm,
} from '../../../shared/utils/vto.utils';

const FIRST_YEAR = 1900;

/**
 * «Транспорт: додати / редагувати». Server errors (a plate already in the account, a rejected field) stay under the
 * fields and the dialog stays open.
 */
@Component({
  selector: 'app-vehicle-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    UiModalComponent,
    FormField,
    UiFormFieldComponent,
    UiSuggestInputComponent,
    UiSelectComponent,
    UiDateInputComponent,
    UiButtonComponent,
  ],
  templateUrl: './vehicle-dialog.component.html',
})
export class VehicleDialogComponent {
  private readonly vto = inject(VtoService);
  private readonly toast = inject(UiToastService);

  readonly entityId = input.required<string>();
  /** The vehicle to edit; null — a new one. */
  readonly vehicle = input<VtoVehicleView | null>(null);
  /** Employees marked «Водій» — the only ones a vehicle can be assigned to. */
  readonly drivers = input<VtoDriverView[]>([]);
  readonly open = input(false);
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly typeOptions: SelectOption[] = VTO_VEHICLE_TYPES.map((v) => ({
    value: v,
    label: v,
  }));
  protected readonly conditionOptions: SelectOption[] = VTO_CONDITIONS.map((v) => ({
    value: v,
    label: v,
  }));

  protected readonly model = signal(emptyVehicleForm());
  protected readonly form = form(this.model, (p) => {
    required(p.type, { message: 'Вкажіть тип транспортного засобу' });
    maxLength(p.type, 100, { message: 'Не довше 100 символів' });
    required(p.brand, { message: 'Вкажіть марку' });
    maxLength(p.brand, 200, { message: 'Не довше 200 символів' });
    maxLength(p.plateNumber, 20, { message: 'Не довше 20 символів' });
    maxLength(p.technicalCondition, 200, { message: 'Не довше 200 символів' });
    maxLength(p.notes, 1000, { message: 'Не довше 1000 символів' });
    validate(p.manufactureYear, ({ value }) => {
      const text = value().trim();
      if (!text) return undefined;
      const year = Number(text);
      return Number.isInteger(year) && year >= FIRST_YEAR && year <= new Date().getFullYear() + 1
        ? undefined
        : { kind: 'year', message: 'Рік випуску — чотири цифри, не з майбутнього' };
    });
    validate(p.residualValue, ({ value }) => {
      const n = parseDecimal(value());
      return n === null || (Number.isFinite(n) && n >= 0)
        ? undefined
        : { kind: 'value', message: 'Вартість у тис. грн — число, не від’ємне' };
    });
  });
  protected readonly saving = signal(false);

  protected readonly heading = computed(() =>
    this.vehicle() ? 'Транспорт: редагувати' : 'Транспорт: додати',
  );

  /** Drivers of the legal entity; a driver who lost the mark but still holds this vehicle stays selectable. */
  protected readonly driverOptions = computed<SelectOption[]>(() => {
    const options = this.drivers().map((d) => ({
      value: d.id,
      label: d.fullName,
      hint: [d.rank, d.vos && `ВОС ${d.vos}`].filter(Boolean).join(' · ') || undefined,
    }));
    const v = this.vehicle();
    if (v?.driverEmployeeId && !options.some((o) => o.value === v.driverEmployeeId)) {
      options.unshift({
        value: v.driverEmployeeId,
        label: v.driverName,
        hint: 'не позначений водієм',
      });
    }
    return options;
  });

  constructor() {
    // every opening starts from the vehicle as it is now (or from an empty form)
    effect(() => {
      if (!this.open()) return;
      const v = this.vehicle();
      untracked(() => {
        this.model.set(v ? vehicleToForm(v) : emptyVehicleForm());
        this.form().reset();
      });
    });
  }

  protected async save(event: Event) {
    event.preventDefault();
    await submit(this.form, async () => {
      const input = vehicleFormToInput(this.model());
      const current = this.vehicle();
      this.saving.set(true);
      try {
        if (current) await this.vto.updateVehicle(this.entityId(), current.id, input);
        else await this.vto.createVehicle(this.entityId(), input);
        this.toast.success(current ? 'Зміни збережено' : 'Транспорт додано');
        this.saved.emit();
        return undefined;
      } catch (err) {
        if (apiErrorStatus(err) === 409) {
          // the only conflict of a vehicle is its plate
          return [
            { fieldTree: this.form.plateNumber, kind: 'server', message: apiErrorMessage(err) },
          ];
        }
        return formSubmitErrors(err, this.form, (message) => this.toast.error(message));
      } finally {
        this.saving.set(false);
      }
    });
  }
}
