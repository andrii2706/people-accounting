import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { applyEach, form, FormField, maxLength, submit, validate } from '@angular/forms/signals';
import {
  type MenuAction,
  UiButtonComponent,
  UiEmptyStateComponent,
  UiMenuComponent,
  UiPageHeaderComponent,
  UiSkeletonListComponent,
  UiToastService,
} from '@mr/ui';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import {
  VTO_CONTAINER_COLUMNS,
  VTO_MAX_REPAIR_ROWS,
  VTO_REPAIR_COLUMNS,
} from '../../../shared/constants/vto.constants';
import type { VtoEquipmentForm } from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { VtoService } from '../../../shared/services/vto.service';
import { formSubmitErrors } from '../../../shared/utils/api-error.utils';
import { injectQueryParamsUpdate } from '../../../shared/utils/router.utils';
import {
  countError,
  countsFormTotal,
  emptyRepairForm,
  equipmentToInput,
  settingsToEquipmentForm,
} from '../../../shared/utils/vto.utils';
import { MESSAGE } from '../../../shared/validators/employee-rules';
import type { VtoEntity } from '../resolvers/vto.resolvers';

const ZERO = '0';
const EMPTY_FORM: VtoEquipmentForm = {
  available: {
    barrels100to150: ZERO,
    barrels200to250: ZERO,
    barrels300to350: ZERO,
    barrels400to500: ZERO,
    canisters: ZERO,
    handPumps: ZERO,
  },
  assigned: {
    barrels100to150: ZERO,
    barrels200to250: ZERO,
    barrels300to350: ZERO,
    barrels400to500: ZERO,
    canisters: ZERO,
    handPumps: ZERO,
  },
  repairs: [],
};

/** «Тара та ремонт»: sections 6 (metal containers, refuelling equipment) and 7 (repair capabilities). */
@Component({
  selector: 'app-vto-equipment',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormField,
    UiPageHeaderComponent,
    UiButtonComponent,
    UiEmptyStateComponent,
    UiMenuComponent,
    UiSkeletonListComponent,
    LegalEntityFilterComponent,
  ],
  templateUrl: './equipment.component.html',
})
export class EquipmentComponent {
  private readonly vto = inject(VtoService);
  private readonly toast = inject(UiToastService);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly auth = inject(AuthService);

  protected readonly containerColumns = VTO_CONTAINER_COLUMNS;
  protected readonly repairColumns = VTO_REPAIR_COLUMNS;
  protected readonly maxRepairRows = VTO_MAX_REPAIR_ROWS;

  /** From vtoEntityResolver; entityId is null while a main administrator has not chosen a legal entity. */
  readonly entity = input.required<VtoEntity>();
  protected readonly entityId = computed(() => this.entity().entityId);

  /** No request without a legal entity. */
  protected readonly data = rxResource({
    params: () => this.entityId() || undefined,
    stream: ({ params: id }) => this.vto.settings(id),
  });

  protected readonly model = signal<VtoEquipmentForm>(EMPTY_FORM);
  protected readonly form = form(this.model, (p) => {
    for (const column of [p.available, p.assigned]) {
      for (const { key } of [
        ...VTO_CONTAINER_COLUMNS,
        { key: 'canisters' as const },
        { key: 'handPumps' as const },
      ]) {
        validate(column[key], ({ value }) => {
          const message = countError(value());
          return message ? { kind: 'count', message } : undefined;
        });
      }
    }
    applyEach(p.repairs, (r) => {
      maxLength(r.specialization, 300, { message: MESSAGE.tooLong(300) });
      for (const { key } of VTO_REPAIR_COLUMNS) {
        validate(r[key], ({ value }) => {
          const message = countError(value());
          return message ? { kind: 'count', message } : undefined;
        });
      }
    });
  });
  protected readonly saving = signal(false);
  protected readonly counts = [
    { name: 'Наявність', field: this.form.available, total: computed(() => this.availableTotal()) },
    { name: 'Призначено', field: this.form.assigned, total: computed(() => this.assignedTotal()) },
  ];

  protected readonly availableTotal = computed(() => countsFormTotal(this.model().available));
  protected readonly assignedTotal = computed(() => countsFormTotal(this.model().assigned));

  private readonly repairCount = computed(() => this.model().repairs.length);
  /** The ⋯ menu of every repair row (rebuilt only when the number of rows changes). */
  protected readonly repairActions = computed<MenuAction[][]>(() =>
    Array.from({ length: this.repairCount() }, (_, index) => [
      {
        label: 'Видалити',
        icon: 'trash',
        danger: true,
        hint: 'Прибрати рядок із розділу 7',
        run: () => this.removeRepair(index),
      },
    ]),
  );

  constructor() {
    // the form starts from what the server returned
    effect(() => {
      const settings = this.data.value();
      if (!settings) return;
      untracked(() => {
        this.model.set(settingsToEquipmentForm(settings));
        this.form().reset();
      });
    });
  }

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected addRepair() {
    if (this.repairCount() >= VTO_MAX_REPAIR_ROWS) return;
    this.model.update((m) => ({ ...m, repairs: [...m.repairs, emptyRepairForm()] }));
  }

  private removeRepair(index: number) {
    this.model.update((m) => ({ ...m, repairs: m.repairs.filter((_, i) => i !== index) }));
  }

  protected async save(event: Event) {
    event.preventDefault();
    const id = this.entityId();
    // nothing to save before the settings are loaded
    if (!id || !this.data.hasValue()) return;
    await submit(this.form, async () => {
      this.saving.set(true);
      try {
        await this.vto.saveSettings(id, equipmentToInput(this.model()));
        this.toast.success('Тару та ремонтні можливості збережено');
        this.data.reload();
        return undefined;
      } catch (err) {
        return formSubmitErrors(err, this.form, (message) => this.toast.error(message));
      } finally {
        this.saving.set(false);
      }
    });
  }
}
