import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  resource,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  CONTRACT_PDF_REFUSED,
  SERVICE_CONTRACT_MAX_MB,
} from '../../../shared/constants/subscription.constants';
import type {
  ServiceContractParty,
  ServiceContractView,
} from '../../../shared/interfaces/subscription.interface';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { apiErrorMessage } from '../../../shared/utils/api-error.utils';
import { isoToDisplay, todayIso } from '../../../shared/utils/date.utils';
import {
  UiAlertComponent,
  UiButtonComponent,
  UiDateInputComponent,
  UiFormFieldComponent,
  UiIconComponent,
  UiSelectComponent,
} from '@mr/ui';

/**
 * /vendor/contracts/new — «Додати договір»: the bilateral service contract, drafted and signed outside the system.
 * Step 1 — the final PDF; steps 2 and 3 — the customer's and the vendor's .p7s, each checked by the server against
 * that PDF. `?id=` continues a contract that is not signed by both yet.
 */
@Component({
  selector: 'app-service-contract-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    UiAlertComponent,
    UiButtonComponent,
    UiDateInputComponent,
    UiFormFieldComponent,
    UiIconComponent,
    UiSelectComponent,
  ],
  templateUrl: './service-contract-form.component.html',
})
export class ServiceContractFormComponent {
  private readonly api = inject(VendorBillingService);
  private readonly router = inject(Router);

  /** ?id= — the contract to continue. */
  readonly id = input<string | undefined>(undefined);

  protected readonly entities = resource({ loader: () => firstValueFrom(this.api.entities()) });
  protected readonly entityOptions = computed(() =>
    (this.entities.hasValue() ? this.entities.value() : []).map((e) => ({
      value: e.id,
      label: e.name,
      hint: e.code,
    })),
  );
  /** The contract named by ?id= (null — no such contract). */
  private readonly resumed = resource({
    params: () => this.id() || undefined,
    loader: async ({ params }) =>
      (await firstValueFrom(this.api.serviceContracts())).find((c) => c.id === params) ?? null,
  });
  /** The latest answer of the server about this contract. */
  private readonly answer = signal<ServiceContractView | null>(null);
  protected readonly contract = computed(
    () => this.answer() ?? (this.resumed.hasValue() ? this.resumed.value() : null),
  );
  protected readonly loading = computed(() => !!this.id() && this.resumed.isLoading());
  protected readonly notFound = computed(
    () => !!this.id() && !this.answer() && this.resumed.hasValue() && !this.resumed.value(),
  );

  // step 1
  protected readonly entityId = signal('');
  protected readonly number = signal('');
  protected readonly date = signal(todayIso());
  protected readonly pdf = signal<File | null>(null);
  protected readonly formError = signal('');

  /** The server's refusal of a party's signature. */
  protected readonly signError = signal<Record<ServiceContractParty, string>>({
    customer: '',
    vendor: '',
  });
  protected readonly busy = signal<'pdf' | ServiceContractParty | null>(null);
  protected readonly maxMb = SERVICE_CONTRACT_MAX_MB;
  protected readonly isoToDisplay = isoToDisplay;

  protected pickPdf(event: Event) {
    const input = event.target as HTMLInputElement;
    this.pdf.set(input.files?.[0] ?? null);
    this.formError.set('');
  }

  protected async submit() {
    const file = this.pdf();
    if (!this.entityId()) return this.formError.set('Оберіть юрособу');
    if (!this.number().trim()) return this.formError.set('Вкажіть номер договору');
    if (!this.date()) return this.formError.set('Вкажіть дату договору');
    if (!file || !isPdfName(file)) return this.formError.set(CONTRACT_PDF_REFUSED);
    if (file.size > SERVICE_CONTRACT_MAX_MB * 1024 * 1024) {
      return this.formError.set(`Файл більший за ${SERVICE_CONTRACT_MAX_MB} МБ`);
    }
    const form = new FormData();
    form.append('legalEntityId', this.entityId());
    form.append('number', this.number().trim());
    form.append('date', this.date());
    form.append('file', file, file.name);
    this.busy.set('pdf');
    this.formError.set('');
    try {
      const created = await this.api.createServiceContract(form);
      this.answer.set(created);
      // a reload continues this contract
      void this.router.navigate([], { queryParams: { id: created.id }, replaceUrl: true });
    } catch (err) {
      this.formError.set(apiErrorMessage(err));
    } finally {
      this.busy.set(null);
    }
  }

  protected pickSignature(party: ServiceContractParty, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.sign(party, file);
  }

  protected async sign(party: ServiceContractParty, file: File) {
    const id = this.contract()?.id;
    if (!id) return;
    this.busy.set(party);
    this.signError.update((e) => ({ ...e, [party]: '' }));
    try {
      this.answer.set(await this.api.addContractSignature(id, party, file));
    } catch (err) {
      this.signError.update((e) => ({ ...e, [party]: apiErrorMessage(err) }));
    } finally {
      this.busy.set(null);
    }
  }
}

/** The server checks the bytes (%PDF-); here only the name or the type, to answer at once. */
function isPdfName(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}
