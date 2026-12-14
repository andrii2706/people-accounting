import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap, type ActivatedRouteSnapshot } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import type { VtoReportData } from '../../../shared/interfaces/vto.interface';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { vtoReportResolver } from './report.resolvers';

// all ids are fictional
function run(entities: string[], query: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: { user: () => ({ legalEntityId: null }) } },
      {
        provide: DictionariesService,
        useValue: { legalEntities: () => entities.map((id) => ({ id })) },
      },
    ],
  });
  const route = { queryParamMap: convertToParamMap(query) } as unknown as ActivatedRouteSnapshot;
  const result = runInInjectionContext(TestBed.inject(EnvironmentInjector), () =>
    vtoReportResolver(route, {} as never),
  ) as Observable<VtoReportData>;
  return { result: firstValueFrom(result), http: TestBed.inject(HttpTestingController) };
}

describe('vtoReportResolver', () => {
  it('без юрособи нічого не запитує', async () => {
    const { result, http } = run(['a', 'b'], { date: '2026-12-01' });
    expect(await result).toMatchObject({ entityId: null, date: '2026-12-01', preview: null });
    http.verify();
  });

  it('перегляд і строк на ?date= для обраної юрособи', async () => {
    const { result, http } = run(['a', 'b'], { entity: 'b', date: '2026-12-01' });
    http
      .expectOne(
        (r) =>
          r.url === 'api/legal-entities/b/vto/preview' && r.params.get('date') === '2026-12-01',
      )
      .flush({ snapshot: {}, warnings: [] });
    http.expectOne('api/legal-entities/b/vto/deadline').flush({ sent: false });
    const data = await result;
    expect(data.entityId).toBe('b');
    expect(data.previewError).toBe('');
    expect(data.deadline).toEqual(expect.objectContaining({ sent: false }));
  });

  it('400 на майбутню дату не скасовує перехід: повідомлення йде на сторінку', async () => {
    const { result, http } = run(['a']);
    http
      .expectOne((r) => r.url === 'api/legal-entities/a/vto/preview')
      .flush(
        { message: 'Дата не може бути в майбутньому' },
        { status: 400, statusText: 'Bad Request' },
      );
    http.expectOne('api/legal-entities/a/vto/deadline').flush({ sent: false });
    const data = await result;
    expect(data.preview).toBeNull();
    expect(data.previewError).toContain('майбутньому');
  });
});
