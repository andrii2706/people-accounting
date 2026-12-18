import { HttpErrorResponse } from '@angular/common/http';
import { of } from 'rxjs';
import type {
  ServiceContractParty,
  ServiceContractView,
  VendorEntityRow,
} from '../../../shared/interfaces/subscription.interface';
import { VendorBillingService } from '../../../shared/services/vendor-billing.service';
import { renderPage } from '../../../testing/page.testing';
import { ServiceContractFormComponent } from './service-contract-form.component';

const ENTITIES: VendorEntityRow[] = [
  { id: 'le1', name: 'ТОВ «Вигадана компанія»', code: '40000011', billingRequired: true },
];
const DRAFT: ServiceContractView = {
  id: 'c1',
  legalEntityId: 'le1',
  entityName: 'ТОВ «Вигадана компанія»',
  edrpou: '40000011',
  headName: 'Тест ТЕСТЕНКО',
  number: '12/2026',
  date: '2026-12-18',
  status: 'DRAFT',
  customerSigned: false,
  vendorSigned: false,
  customerSignerName: '',
  vendorSignerName: '',
  signedAt: null,
};
const pdf = () => new File(['%PDF-1.7'], 'dohovir.pdf', { type: 'application/pdf' });
const p7s = () => new File([new Uint8Array([0x30, 0x82])], 'pidpys.p7s');

type State = {
  entityId: { set: (v: string) => void };
  number: { set: (v: string) => void };
  date: { set: (v: string) => void };
  pdf: { set: (f: File | null) => void };
  submit: () => Promise<void>;
  sign: (party: ServiceContractParty, file: File) => Promise<void>;
};

function render(inputs: Record<string, unknown> = {}, contracts: ServiceContractView[] = []) {
  const service = {
    entities: () => of(ENTITIES),
    serviceContracts: () => of(contracts),
    createServiceContract: vi.fn(async (_form: FormData) => DRAFT),
    addContractSignature: vi.fn(
      async (
        _id: string,
        party: ServiceContractParty,
        _file: File,
      ): Promise<ServiceContractView> =>
        party === 'customer'
          ? { ...DRAFT, customerSigned: true, customerSignerName: 'Тестенко Тест Тестович' }
          : {
              ...DRAFT,
              status: 'SIGNED',
              customerSigned: true,
              vendorSigned: true,
              customerSignerName: 'Тестенко Тест Тестович',
              vendorSignerName: 'Постачальник Тестовий',
              signedAt: '2026-12-18T10:00:00Z',
            },
    ),
  };
  const page = renderPage<ServiceContractFormComponent, State>(ServiceContractFormComponent, {
    inputs,
    providers: [{ provide: VendorBillingService, useValue: service }],
  });
  return { ...page, service };
}

describe('ServiceContractFormComponent — «Додати договір»', () => {
  it('uploads the PDF then shows the signature steps', async () => {
    const { s, el, update, service, navigate } = render();
    expect(el.textContent).toContain('Додати договір про надання послуг');
    expect(el.querySelector('input[type="file"][accept=".pdf,application/pdf"]')).toBeTruthy();
    s.entityId.set('le1');
    s.number.set('12/2026');
    s.date.set('2026-12-18');
    s.pdf.set(pdf());
    await s.submit();
    update();
    const form = service.createServiceContract.mock.calls[0][0];
    expect(form.get('legalEntityId')).toBe('le1');
    expect(form.get('number')).toBe('12/2026');
    expect(form.get('date')).toBe('2026-12-18');
    expect((form.get('file') as File).name).toBe('dohovir.pdf');
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { id: 'c1' } }),
    );
    expect(el.textContent).toContain('Договір № 12/2026');
    expect(el.textContent).toContain('Має підписати керівник: Тест ТЕСТЕНКО');
    expect(el.querySelector('[data-step="customer"] input[type="file"]')).toBeTruthy();
  });

  it('refuses a file that is not a PDF before sending it', async () => {
    const { s, el, update, service } = render();
    s.entityId.set('le1');
    s.number.set('12/2026');
    s.pdf.set(new File(['PK'], 'dohovir.docx'));
    await s.submit();
    update();
    expect(service.createServiceContract).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Договір приймаємо лише у PDF');
  });

  it('shows the refusal message of a wrong .p7s', async () => {
    const { s, el, update, service } = render({ id: 'c1' }, [DRAFT]);
    await vi.waitFor(() => {
      update();
      expect(el.textContent).toContain('Договір № 12/2026');
    });
    const message =
      'Підписав «Іншенко Інша Іванівна», а керівник в картці юрособи — «Тест ТЕСТЕНКО». Договір підписує керівник своїм КЕП.';
    service.addContractSignature.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 400, error: { message } }),
    );
    await s.sign('customer', p7s());
    update();
    expect(el.querySelector('[data-step="customer"]')?.textContent).toContain(message);
    expect(el.textContent).toContain('Підпис не прийнято');
  });

  it('after the vendor signature shows «Договір підписано обома сторонами» and a link back', async () => {
    const { s, el, update } = render({ id: 'c1' }, [DRAFT]);
    await vi.waitFor(() => {
      update();
      expect(el.textContent).toContain('Договір № 12/2026');
    });
    await s.sign('customer', p7s());
    update();
    expect(el.querySelector('[data-step="customer"]')?.textContent).toContain(
      'Тестенко Тест Тестович',
    );
    await s.sign('vendor', p7s());
    update();
    expect(el.textContent).toContain('Договір підписано обома сторонами');
    expect(el.textContent).toContain('Постачальник Тестовий');
    const back = [...el.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('До підписаних документів'),
    );
    expect(back?.getAttribute('href')).toBe('/vendor/subscriptions');
  });
});
