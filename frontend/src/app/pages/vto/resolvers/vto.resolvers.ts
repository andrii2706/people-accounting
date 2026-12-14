import { inject } from '@angular/core';
import type { ResolveFn } from '@angular/router';
import { AuthService } from '../../../shared/services/auth.service';
import { DictionariesService } from '../../../shared/services/dictionaries.service';

/** The legal entity a «Транспорт (ВТО)» page works with; null — the page asks to choose one. */
export interface VtoEntity {
  entityId: string | null;
}

/**
 * ?entity= — the chosen one; otherwise the legal entity of the user, otherwise the only one there is. A main
 * administrator with several legal entities and no choice gets null.
 */
export const vtoEntityResolver: ResolveFn<VtoEntity> = (route) => {
  const auth = inject(AuthService);
  const entities = inject(DictionariesService).legalEntities();
  const chosen = route.queryParamMap.get('entity');
  // `||`, not `??`: an empty id never reaches the API
  const entityId =
    (chosen && entities.some((e) => e.id === chosen) ? chosen : '') ||
    auth.user()?.legalEntityId ||
    (entities.length === 1 ? entities[0].id : '') ||
    null;
  return { entityId };
};
