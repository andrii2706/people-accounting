import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type { Letter } from '../../../shared/interfaces/letter.interface';
import type { VtoPreview, VtoReportData } from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { authStub, dictionariesStub, toastStub } from '../../../testing/fixtures.testing';
import { VtoReportComponent } from './vto-report.component';

// all data is fictional
const PREVIEW: VtoPreview = {
  snapshot: {
    reportDate: '2026-12-10',
    tckName: 'Умовний ОРТЦК та СП',
    org: {
      fullName: 'ТОВ «Вигадана»',
      shortName: 'Вигадана',
      edrpou: '40000001',
      address: '',
      postalCode: '',
      headPosition: '',
      headName: '',
    },
    ownershipForm: 'приватна',
    garageLocation: '',
    contacts: [],
    alertPhone: '',
    vehicles: [
      {
        type: 'Вантажний автомобіль',
        brand: 'Вигадана Модель',
        plateNumber: 'ВС1234АА',
        technicalCondition: 'справний',
        manufactureYear: 2019,
        residualValue: 412.5,
        person: {
          fullName: 'Вигаданий Петро Іванович',
          birthYear: '1988',
          vos: '837037',
          rank: 'солдат',
          address: 'м. Умовне, вул. Тестова, 7',
        },
      },
      {
        type: 'Причіп',
        brand: 'Причіп-1',
        plateNumber: 'ВС0451ХТ',
        technicalCondition: 'справний',
        manufactureYear: 2021,
        residualValue: 36.2,
        person: null,
      },
    ],
    containers: {
      available: {
        barrels100to150: 0,
        barrels200to250: 0,
        barrels300to350: 0,
        barrels400to500: 0,
        canisters: 0,
        handPumps: 0,
      },
      assigned: {
        barrels100to150: 0,
        barrels200to250: 0,
        barrels300to350: 0,
        barrels400to500: 0,
        canisters: 0,
        handPumps: 0,
      },
    },
    repairs: [],
    driversTotal: 4,
    driversLiable: 3,
  },
  warnings: [
    { code: 'VEHICLE_WITHOUT_PERSON', message: 'Причіп-1 — без закріпленого працівника.' },
  ],
};

const DEADLINE = {
  from: '2026-07-01',
  to: '2026-12-31',
  deadline: '2026-12-20',
  submitBy: '2026-12-18',
  daysLeft: 10,
  sent: false,
  lastLetter: null,
};

const letter = (over: Partial<Letter> = {}) =>
  ({
    id: 'l1',
    number: 'ВО-1209',
    date: '2026-12-09',
    type: 'VTO_STATEMENT',
    status: 'DRAFT',
    tckId: 't1',
    tck: { id: 't1', name: 'Умовний ОРТЦК та СП' },
    legalEntityId: 'le1',
    params: {
      vtoSummary: {
        reportDate: '2026-12-09',
        vehicles: 3,
        driversTotal: 4,
        driversLiable: 3,
        tckName: 'Умовний ОРТЦК та СП',
      },
    },
    external: false,
    sentAt: null,
    ...over,
  }) as unknown as Letter;

async function render(over: Partial<VtoReportData> = {}, letters: Letter[] = [letter()]) {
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
  const fixture = TestBed.createComponent(VtoReportComponent);
  const report: VtoReportData = {
    entityId: 'le1',
    date: '2026-12-10',
    preview: PREVIEW,
    previewError: '',
    deadline: DEADLINE,
    ...over,
  };
  fixture.componentRef.setInput('report', report);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  if (report.entityId) {
    http
      .expectOne((r) => r.url === 'api/letters' && r.params.get('type') === 'VTO_STATEMENT')
      .flush(letters);
    await fixture.whenStable();
    fixture.detectChanges();
  }
  return { fixture, el: fixture.nativeElement as HTMLElement, http };
}

const button = (el: HTMLElement, text: string) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as
    HTMLButtonElement | undefined;

describe('VtoReportComponent — «Відомість ВТО»', () => {
  it('таблиця розділу 5: об’єднаний заголовок і прочерки для рядка без людини', async () => {
    const { el } = await render();
    const head = el.querySelector('thead')!;
    expect(head.querySelector('th[colspan="5"]')?.textContent).toContain(
      'Інформація про громадянина',
    );
    const rows = [...el.querySelectorAll('table')[0].querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('412,5');
    expect(rows[0].textContent).toContain('Вигаданий Петро Іванович');
    const dashes = [...rows[1].querySelectorAll('td')].slice(7).map((td) => td.textContent?.trim());
    expect(dashes).toEqual(['—', '—', '—', '—', '—']);
  });

  it('картки, банер строку та попередження', async () => {
    const { el } = await render();
    const cards = [...el.querySelectorAll('.grid .card p.text-2xl')].map((p) =>
      p.textContent?.trim(),
    );
    expect(cards).toEqual(['2', '4', '3']);
    expect(el.textContent).toContain('Умовний ОРТЦК та СП');
    expect(el.textContent).toContain('Відомість ВТО до 20.12.2026 ще не подано');
    expect(el.textContent).toContain('Причіп-1 — без закріпленого працівника.');
    expect(el.querySelector('a[href^="/vto/requisites"]')).not.toBeNull();
  });

  it('NO_TCK показано помилкою з посиланням на реквізити й блокує реєстрацію', async () => {
    const { el } = await render({
      preview: {
        ...PREVIEW,
        warnings: [{ code: 'NO_TCK', message: 'Не вказано ТЦК, до якого подається відомість.' }],
      },
    });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Не вказано ТЦК');
    expect(el.querySelector('[role="alert"] a')?.getAttribute('href')).toContain('/vto/requisites');
    expect(button(el, 'Зареєструвати лист')?.disabled).toBe(true);
  });

  it('майбутня дата: повідомлення сервера замість відомості, реєстрація закрита', async () => {
    const { el } = await render({ preview: null, previewError: 'Дата не може бути в майбутньому' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Дата не може бути в майбутньому',
    );
    expect(el.querySelector('table th[colspan="5"]')).toBeNull();
    expect(button(el, 'Зареєструвати лист')?.disabled).toBe(true);
  });

  it('без юрособи — підказка, жодних запитів', async () => {
    const { el, http } = await render({ entityId: null, preview: null, deadline: null });
    expect(el.textContent).toContain('Оберіть юридичну особу');
    http.verify();
  });

  it('зареєстровані відомості: лише юрособи, зведення без персональних даних, меню дій', async () => {
    const { el } = await render({}, [letter(), letter({ id: 'l2', legalEntityId: 'le2' })]);
    const table = el.querySelectorAll('table')[1];
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('ВО-1209');
    expect(rows[0].textContent).toContain('09.12.2026');
    expect(rows[0].textContent).toContain('4 / 3');
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('/letters/l1');
    expect(rows[0].querySelector('app-letter-status')).not.toBeNull();
    expect(rows[0].querySelector('ui-menu')).not.toBeNull();
  });

  it('створення листа шле reportDate = дата сторінки і відкриває лист', async () => {
    const { fixture, el, http } = await render({ date: '2026-12-05' });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button(el, 'Зареєструвати лист')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-vto-letter-dialog')?.textContent).toContain(
      'Що піде у відомість на 05.12.2026',
    );
    (el.querySelector('#vto-letter-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    const req = http.expectOne('api/letters/vto');
    expect(req.request.body.reportDate).toBe('2026-12-05');
    expect(req.request.body.legalEntityId).toBe('le1');
    expect(req.request.body.number).toBeUndefined();
    req.flush({ id: 'new1', number: 'ВО-1210' });
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/letters', 'new1']);
  });
});
