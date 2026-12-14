import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type { OperationalReport } from '../../../shared/interfaces/report.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, toastStub } from '../../../testing/fixtures.testing';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { OperationalComponent } from './operational.component';

const REPORT: OperationalReport = {
  date: '2026-11-30',
  rows: [
    {
      code: '1.',
      title: 'Військовозобов’язані — усього',
      total: 5,
      mobilizationOrders: 1,
      reserved: 2,
      other: 2,
      hiredSince2020: 3,
      dismissedSince2020: 0,
    },
  ],
};

function render(dict: object = dictionariesStub()) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: authStub() },
      { provide: DictionariesService, useValue: dict },
      { provide: UiToastService, useValue: toastStub() },
    ],
  });
  const fixture = TestBed.createComponent(OperationalComponent);
  fixture.componentRef.setInput('report', REPORT);
  fixture.detectChanges();
  return fixture;
}

describe('OperationalComponent — відомість оперативного обліку', () => {
  it('короткі заголовки граф, повна назва — у підказці; числа в тому ж порядку', () => {
    const el = render().nativeElement as HTMLElement;
    const th = [...el.querySelectorAll('thead th')];
    expect(th.map((h) => h.textContent?.trim())).toEqual([
      '№',
      'Група',
      'Усього',
      'Моброзп.',
      'Бронь',
      'Без броні/розп.',
      'Прийн. з 2020',
      'Звільн. з 2020',
    ]);
    expect(th[5].getAttribute('title')).toBe('Не заброньовані, без мобілізаційних розпоряджень');
    expect(th[6].getAttribute('title')).toBe('Прийнято з 01.01.2020');
    const cells = [...el.querySelectorAll('tbody td')].map((td) => td.textContent?.trim());
    expect(cells).toEqual(['1.', 'Військовозобов’язані — усього', '5', '1', '2', '2', '3', '—']);
  });

  it('«Кандидати на бронювання» — .docx на дату відомості (A9)', async () => {
    const fixture = render();
    const files = TestBed.inject(FileDownloadService);
    const download = vi.spyOn(files, 'download').mockResolvedValue(undefined);
    const el = fixture.nativeElement as HTMLElement;
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Кандидати на бронювання'),
    ) as HTMLButtonElement;
    button.click();
    expect(download).toHaveBeenCalledWith(
      'api/reports/reservation-candidates/docx?date=2026-11-30',
      'kandydaty-na-bronyuvannya.docx',
    );
  });

  it('кілька юросіб і жодну не обрано — у кожної своя відомість і свій лист', async () => {
    const dict = {
      ...dictionariesStub(),
      legalEntities: signal([
        { id: 'le1', fullName: 'ТОВ «Вигадана»', shortName: 'Вигадана', edrpou: '40000001' },
        { id: 'le2', fullName: 'ТОВ «Умовна»', shortName: '', edrpou: '40000002' },
      ]),
      severalLegalEntities: () => true,
    };
    const fixture = render(dict);
    const http = TestBed.inject(HttpTestingController);
    const el = fixture.nativeElement as HTMLElement;
    // no single document while no legal entity is chosen
    expect(el.textContent).not.toContain('.docx');
    for (const [id, total] of [
      ['le1', 3],
      ['le2', 0],
    ] as const) {
      http
        .expectOne((r) => r.url === 'api/reports/operational' && r.params.get('entity') === id)
        .flush({ ...REPORT, rows: [{ ...REPORT.rows[0], total }] });
    }
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const rows = [...el.querySelectorAll('section tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['Вигадана', '40000001', '3'],
      ['ТОВ «Умовна»', '40000002', '0'],
    ]);
    http.verify();
  });
});
