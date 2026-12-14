import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UiToastService } from '@mr/ui';
import type { TckExtractSummary } from '../../../shared/interfaces/report.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { FileDownloadService } from '../../../shared/services/file-download.service';
import { authStub, dictionariesStub, internals } from '../../../testing/fixtures.testing';
import { ExtractsComponent } from './extracts.component';

/** One fictional TCK with people of two legal entities, and one row whose people have no legal entity. */
const row = (over: Partial<TckExtractSummary>): TckExtractSummary => ({
  tckId: 't1',
  tckName: 'Вигаданий РТЦК та СП',
  legalEntityId: 'le1',
  legalEntityName: 'Вигадана компанія',
  sections: { OFFICERS: 0, SOLDIERS: 1, WOMEN: 0, CONSCRIPTS: 0 },
  total: 1,
  lastLetter: null,
  ...over,
});
const EXTRACTS = [
  row({}),
  row({ legalEntityId: 'le2', legalEntityName: 'Друга компанія' }),
  row({ tckId: 't2', tckName: 'Інший РТЦК та СП', legalEntityId: null, legalEntityName: '' }),
];

function render(several: boolean) {
  const download = vi.fn(async () => undefined);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: authStub() },
      {
        provide: DictionariesService,
        useValue: { ...dictionariesStub(), severalLegalEntities: () => several },
      },
      { provide: UiToastService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: FileDownloadService, useValue: { download, busy: () => null } },
    ],
  });
  const fixture = TestBed.createComponent(ExtractsComponent);
  fixture.componentRef.setInput('extracts', EXTRACTS);
  fixture.detectChanges();
  return { fixture, download, el: fixture.nativeElement as HTMLElement };
}

type State = {
  downloadExtract: (item: TckExtractSummary, section?: string) => void;
  withoutEntity: (item: TckExtractSummary) => boolean;
  rowActions: (item: TckExtractSummary, count: number) => { label: string; run?: () => unknown }[];
};

describe('ExtractsComponent — витяги для звірок', () => {
  it('кілька юросіб без вибору: витяг кожного рядка — від імені його юрособи', () => {
    const { fixture, download, el } = render(true);
    const s = internals<State>(fixture.componentInstance);
    expect(el.textContent).toContain('від Друга компанія');
    expect(el.querySelector('thead')?.textContent).toContain('Ряд./серж.');
    expect(el.textContent).not.toContain('оберіть юрособу');
    s.downloadExtract(EXTRACTS[1]);
    expect(download).toHaveBeenCalledWith(expect.stringContaining('entity=le2'), 'vytiah.docx');
    expect(s.withoutEntity(EXTRACTS[0])).toBe(false);
    expect(s.withoutEntity(EXTRACTS[2])).toBe(true);
    expect(el.textContent).toContain('У картках не вказано юрособу');
    expect(s.rowActions(EXTRACTS[2], 1)).toEqual([]);
  });

  it('одна юрособа — усі дії рядка в його меню', () => {
    const { fixture, el } = render(false);
    const s = internals<State>(fixture.componentInstance);
    expect(s.withoutEntity(EXTRACTS[2])).toBe(false);
    // every action of a row is in its menu
    expect(el.querySelectorAll('tbody ui-menu')).toHaveLength(3);
    expect(el.querySelectorAll('tbody ui-button, tbody a[download]')).toHaveLength(0);
    expect(s.rowActions(EXTRACTS[0], 1).map((a) => a.label)).toEqual([
      'Витяг .docx',
      'Зареєструвати лист',
    ]);
    const withLetter = {
      ...EXTRACTS[0],
      sections: { OFFICERS: 1, SOLDIERS: 2, WOMEN: 0, CONSCRIPTS: 0 },
      lastLetter: { id: 'l1', number: '7', date: '2026-11-20', status: 'SENT' as const },
    };
    expect(s.rowActions(withLetter, 3).map((a) => a.label)).toEqual([
      'Витяг .docx',
      'Лише офіцерський склад (1)',
      'Лише рядовий, сержантський і старшинський склад (2)',
      'Зареєструвати лист',
      'Відкрити лист № 7',
      'Супровідний лист',
      'Усе одним архівом .zip',
      'Опис вкладення ф. 107',
      'Конверт / наклейка',
    ]);
  });
});
