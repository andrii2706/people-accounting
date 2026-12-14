import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import {
  type MenuAction,
  UiBadgeComponent,
  UiButtonComponent,
  UiButtonLinkDirective,
  UiCheckboxComponent,
  UiConfirmService,
  UiDateInputComponent,
  UiEmptyStateComponent,
  UiFormFieldComponent,
  UiIconComponent,
  UiMenuComponent,
  UiModalComponent,
  UiPageHeaderComponent,
  UiSkeletonListComponent,
  UiToastService,
} from '@mr/ui';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import type { VtoDriverView, VtoVehicleView } from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { VtoService } from '../../../shared/services/vto.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { isoToDisplay, todayIso } from '../../../shared/utils/date.utils';
import { injectQueryParamsUpdate } from '../../../shared/utils/router.utils';
import { conditionTone, deadlineText, formatThousands } from '../../../shared/utils/vto.utils';
import type { VtoEntity } from '../resolvers/vto.resolvers';
import { VehicleDialogComponent } from '../vehicle-dialog/vehicle-dialog.component';

/** A table row: the vehicle with the driver it is assigned to. */
interface VehicleRow {
  vehicle: VtoVehicleView;
  /** The driver card of the employee; null when he is not marked «Водій» (or nobody is assigned). */
  driver: VtoDriverView | null;
  actions: MenuAction[];
}

/** «Транспорт і техніка»: the vehicles of one legal entity and the employees assigned to them. */
@Component({
  selector: 'app-vto-vehicles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiPageHeaderComponent,
    UiButtonComponent,
    UiButtonLinkDirective,
    UiBadgeComponent,
    UiCheckboxComponent,
    UiDateInputComponent,
    UiEmptyStateComponent,
    UiFormFieldComponent,
    UiIconComponent,
    UiMenuComponent,
    UiModalComponent,
    UiSkeletonListComponent,
    LegalEntityFilterComponent,
    VehicleDialogComponent,
  ],
  templateUrl: './vehicles.component.html',
})
export class VehiclesComponent {
  private readonly vto = inject(VtoService);
  private readonly toast = inject(UiToastService);
  private readonly confirm = inject(UiConfirmService);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly auth = inject(AuthService);
  protected readonly formatThousands = formatThousands;
  protected readonly tone = conditionTone;
  protected readonly display = isoToDisplay;

  /** From vtoEntityResolver; entityId is null while a main administrator has not chosen a legal entity. */
  readonly entity = input.required<VtoEntity>();
  protected readonly entityId = computed(() => this.entity().entityId);

  /** No request without a legal entity. */
  protected readonly data = rxResource({
    params: () => this.entityId() || undefined,
    stream: ({ params: id }) =>
      forkJoin({
        vehicles: this.vto.vehicles(id),
        drivers: this.vto.drivers(id),
        deadline: this.vto.deadline(id),
      }),
  });

  protected readonly showDisposed = signal(false);
  protected readonly vehicles = computed(() => this.data.value()?.vehicles ?? []);
  protected readonly drivers = computed(() => this.data.value()?.drivers ?? []);
  protected readonly disposedCount = computed(
    () => this.vehicles().filter((v) => v.disposedAt).length,
  );
  protected readonly banner = computed(() => {
    const d = this.data.value()?.deadline;
    return d ? deadlineText(d) : null;
  });
  protected readonly sent = computed(() => this.data.value()?.deadline.sent ?? false);

  protected readonly rows = computed<VehicleRow[]>(() => {
    const byId = new Map(this.drivers().map((d) => [d.id, d]));
    return this.vehicles()
      .filter((v) => this.showDisposed() || !v.disposedAt)
      .map((vehicle) => ({
        vehicle,
        driver: (vehicle.driverEmployeeId && byId.get(vehicle.driverEmployeeId)) || null,
        actions: this.actionsOf(vehicle),
      }));
  });

  protected readonly liableCount = computed(() => this.drivers().filter((d) => d.liable).length);
  protected readonly withoutVehicleCount = computed(
    () => this.drivers().filter((d) => d.vehicleIds.length === 0).length,
  );
  /** «До відомості» keeps the chosen legal entity. */
  protected readonly reportQuery = computed(() => {
    const id = this.entityId();
    return id ? { entity: id } : {};
  });

  /** The vehicle dialog: open for a new vehicle (editing = null) or for editing one. */
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<VtoVehicleView | null>(null);

  /** The «Зняти з обліку» dialog. */
  protected readonly disposing = signal<VtoVehicleView | null>(null);
  protected readonly disposeDate = signal(todayIso());
  protected readonly disposeSaving = signal(false);
  protected readonly disposeError = computed(() => {
    const v = this.disposing();
    if (!v) return '';
    if (!this.disposeDate()) return 'Вкажіть дату';
    return v.acquiredAt && this.disposeDate() < v.acquiredAt
      ? `Раніше за дату, з якої транспорт на балансі (${isoToDisplay(v.acquiredAt)})`
      : '';
  });

  protected setEntity(entity: string) {
    void this.updateQuery({ entity });
  }

  protected openAdd() {
    this.editing.set(null);
    this.dialogOpen.set(true);
  }

  protected onSaved() {
    this.dialogOpen.set(false);
    this.data.reload();
  }

  protected detail(row: VehicleRow): string {
    const d = row.driver;
    if (!d) return '';
    return [
      d.rank,
      d.vos && `ВОС ${d.vos}`,
      d.liable ? 'військовозобов’язаний' : 'не військовозобов’язаний',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  private actionsOf(v: VtoVehicleView): MenuAction[] {
    if (!this.auth.canEdit()) return [];
    const actions: MenuAction[] = [
      {
        label: 'Редагувати',
        icon: 'edit',
        run: () => {
          this.editing.set(v);
          this.dialogOpen.set(true);
        },
      },
    ];
    if (!v.disposedAt) {
      actions.push({
        label: 'Зняти з обліку',
        icon: 'minus',
        hint: 'Продано, списано, передано — з дати',
        run: () => {
          this.disposeDate.set(todayIso());
          this.disposing.set(v);
        },
      });
    }
    actions.push({
      label: 'Видалити',
      icon: 'trash',
      danger: true,
      hint: 'Лише внесене помилково',
      run: () => this.remove(v),
    });
    return actions;
  }

  protected async dispose() {
    const v = this.disposing();
    const id = this.entityId();
    if (!v || !id || this.disposeError()) return;
    this.disposeSaving.set(true);
    try {
      await this.vto.updateVehicle(id, v.id, { disposedAt: this.disposeDate() });
      this.toast.success('Знято з обліку');
      this.disposing.set(null);
      this.data.reload();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.disposeSaving.set(false);
    }
  }

  private async remove(v: VtoVehicleView) {
    const id = this.entityId();
    if (!id) return;
    const ok = await this.confirm.confirm({
      title: `Видалити «${v.brand}»${v.plateNumber ? ` (${v.plateNumber})` : ''}?`,
      text: 'Видаляйте лише те, що внесено помилково. Проданий чи списаний транспорт краще зняти з обліку.',
      confirmLabel: 'Видалити',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await this.vto.deleteVehicle(id, v.id);
      this.toast.success('Транспорт видалено');
      this.data.reload();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    }
  }
}
