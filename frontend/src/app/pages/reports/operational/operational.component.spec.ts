import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type { OperationalReport } from '../../../shared/interfaces/report.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, toastStub } from '../../../testing/fixtures.testing';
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

function render() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: authStub() },
      { provide: DictionariesService, useValue: dictionariesStub() },
      { provide: UiToastService, useValue: toastStub() },
    ],
  });
  const fixture = TestBed.createComponent(OperationalComponent);
  fixture.componentRef.setInput('report', REPORT);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('OperationalComponent — відомість оперативного обліку', () => {
  it('короткі заголовки граф, повна назва — у підказці; числа в тому ж порядку', () => {
    const el = render();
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
});
