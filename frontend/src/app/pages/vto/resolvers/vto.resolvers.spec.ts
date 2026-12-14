import { EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap, type ActivatedRouteSnapshot } from '@angular/router';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';
import { vtoEntityResolver } from './vto.resolvers';

// all ids are fictional
function resolve(
  entities: string[],
  userEntity: string | null,
  query: Record<string, string> = {},
) {
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: { user: () => ({ legalEntityId: userEntity }) } },
      {
        provide: DictionariesService,
        useValue: { legalEntities: () => entities.map((id) => ({ id })) },
      },
    ],
  });
  const route = { queryParamMap: convertToParamMap(query) } as unknown as ActivatedRouteSnapshot;
  return runInInjectionContext(TestBed.inject(EnvironmentInjector), () =>
    vtoEntityResolver(route, {} as never),
  );
}

describe('vtoEntityResolver', () => {
  it('?entity= — обрана юрособа зі списку', () => {
    expect(resolve(['a', 'b'], null, { entity: 'b' })).toEqual({ entityId: 'b' });
  });
  it('чужа юрособа в ?entity= не береться; діє юрособа користувача', () => {
    expect(resolve(['a'], 'a', { entity: 'zzz' })).toEqual({ entityId: 'a' });
  });
  it('головний адмін із кількома юрособами без вибору — null', () => {
    expect(resolve(['a', 'b'], null)).toEqual({ entityId: null });
  });
  it('єдина юрособа — вона', () => {
    expect(resolve(['a'], null)).toEqual({ entityId: 'a' });
  });
  it('порожній id юрособи користувача не йде в API: діє єдина юрособа', () => {
    expect(resolve(['a'], '')).toEqual({ entityId: 'a' });
  });
  it('порожній id юрособи користувача і порожній ?entity= з кількома юрособами — null', () => {
    expect(resolve(['a', 'b'], '', { entity: '' })).toEqual({ entityId: null });
  });
});
