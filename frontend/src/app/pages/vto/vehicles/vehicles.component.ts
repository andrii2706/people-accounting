import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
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
  UiSelectComponent,
  UiSkeletonListComponent,
  UiToastService,
} from '@mr/ui';
import {
  VTO_DISPOSAL_BASIS_OPTIONS,
  VTO_DISPOSAL_NOTICE_DAYS,
} from '../../../shared/constants/vto.constants';
import { LegalEntityFilterComponent } from '../../../shared/components/legal-entity-filter/legal-entity-filter.component';
import type {
  VtoDisposalBasis,
  VtoDriverView,
  VtoVehicleView,
} from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { VtoService } from '../../../shared/services/vto.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { isoToDisplay, todayIso } from '../../../shared/utils/date.utils';
import { injectQueryParamsUpdate } from '../../../shared/utils/router.utils';
import {
  conditionTone,
  deadlineText,
  disposalNoticeBadge,
  disposalsToReport,
  formatThousands,
  isDisposalUnreported,
} from '../../../shared/utils/vto.utils';
import type { VtoEntity } from '../resolvers/vto.resolvers';
import { VehicleDialogComponent } from '../vehicle-dialog/vehicle-dialog.component';

/** A table row: the vehicle with the driver it is assigned to. */
interface VehicleRow {
  vehicle: VtoVehicleView;
  /** The driver card of the employee; null when he is not marked «Водій» (or nobody is assigned). */
  driver: VtoDriverView | null;
  /** Taken off the books: whether the TCK has been notified (p. 15, 7 days); null — on the books. */
  notice: { text: string; tone: 'ok' | 'warning' | 'danger' } | null;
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
    UiSelectComponent,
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
  private readonly router = inject(Router);
  private readonly updateQuery = injectQueryParamsUpdate();
  protected readonly auth = inject(AuthService);
  protected readonly formatThousands = formatThousands;
  protected readonly tone = conditionTone;
  protected readonly display = isoToDisplay;
  protected readonly basisOptions = VTO_DISPOSAL_BASIS_OPTIONS;
  protected readonly noticeDays = VTO_DISPOSAL_NOTICE_DAYS;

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
    const today = todayIso();
    return this.vehicles()
      .filter((v) => this.showDisposed() || !v.disposedAt)
      .map((vehicle) => ({
        vehicle,
        driver: (vehicle.driverEmployeeId && byId.get(vehicle.driverEmployeeId)) || null,
        notice: disposalNoticeBadge(vehicle, today),
        actions: this.actionsOf(vehicle),
      }));
  });

  /** Taken off the books, the TCK not notified yet (p. 15 — within 7 days): the banner of the page. */
  protected readonly unreported = computed(() => this.vehicles().filter(isDisposalUnreported));
  /** Of them — without any notice formed: «Сформувати повідомлення ТЦК» forms one letter for all of them. */
  protected readonly toReport = computed(() => disposalsToReport(this.vehicles()));
  /** The nearest last day of the term among them; overdue — some term has passed. */
  protected readonly unreportedDue = computed(() => {
    const dates = this.unreported()
      .map((v) => v.disposalNoticeDue)
      .filter((d): d is string => !!d)
      .sort();
    return { first: dates[0] ?? null, overdue: dates.some((d) => d < todayIso()) };
  });
  protected readonly noticeBusy = signal(false);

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

  /** The «Зняти з обліку» dialog (also «Підстава і кому» of a vehicle already taken off the books). */
  protected readonly disposing = signal<VtoVehicleView | null>(null);
  protected readonly disposeDate = signal(todayIso());
  /** «SOLD» | «WRITTEN_OFF» | «TRANSFERRED»; empty — not said. */
  protected readonly disposeBasis = signal('');
  /** The new owner: the name and the code. */
  protected readonly disposeTo = signal('');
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
        run: () => this.openDispose(v),
      });
    } else {
      actions.push({
        label: 'Підстава і кому передано',
        icon: 'edit',
        hint: 'Для повідомлення ТЦК',
        run: () => this.openDispose(v),
      });
      const notice = v.disposalNotice;
      if (notice) {
        actions.push({
          label: `Відкрити повідомлення № ${notice.number}`,
          icon: 'fileText',
          run: () => void this.router.navigate(['/letters', notice.id]),
        });
      } else {
        actions.push({
          label: 'Сформувати повідомлення ТЦК',
          icon: 'fileText',
          hint: `Про відчуження — протягом ${VTO_DISPOSAL_NOTICE_DAYS} днів`,
          run: () => this.formNotice([v.id]),
        });
      }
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

  private openDispose(v: VtoVehicleView) {
    this.disposeDate.set(v.disposedAt ?? todayIso());
    this.disposeBasis.set(v.disposalBasis ?? '');
    this.disposeTo.set(v.disposedTo ?? '');
    this.disposing.set(v);
  }

  protected async dispose() {
    const v = this.disposing();
    const id = this.entityId();
    if (!v || !id || this.disposeError()) return;
    this.disposeSaving.set(true);
    try {
      await this.vto.updateVehicle(id, v.id, {
        disposedAt: this.disposeDate(),
        disposalBasis: (this.disposeBasis() || null) as VtoDisposalBasis | null,
        disposedTo: this.disposeTo().trim(),
      });
      this.toast.success(
        v.disposedAt
          ? 'Збережено'
          : `Знято з обліку. Повідомте ТЦК протягом ${VTO_DISPOSAL_NOTICE_DAYS} днів — «Сформувати повідомлення ТЦК»`,
      );
      this.disposing.set(null);
      this.data.reload();
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.disposeSaving.set(false);
    }
  }

  /**
   * «Сформувати повідомлення ТЦК»: the vehicles are frozen into a new letter (p. 15 of the Regulation on the military
   * transport duty) — then the letter page: number, document, signing, «надіслано».
   */
  protected async formNotice(vehicleIds: string[]) {
    const id = this.entityId();
    if (!id || !vehicleIds.length || this.noticeBusy()) return;
    this.noticeBusy.set(true);
    try {
      const letter = await this.vto.createDisposalLetter({ legalEntityId: id, vehicleIds });
      this.toast.success('Повідомлення сформовано');
      await this.router.navigate(['/letters', letter.id]);
    } catch (err) {
      this.toast.error(apiErrorMessage(err));
    } finally {
      this.noticeBusy.set(false);
    }
  }

  protected formAllNotices() {
    return this.formNotice(this.toReport().map((v) => v.id));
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
