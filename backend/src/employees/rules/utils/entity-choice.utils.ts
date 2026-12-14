import { BadRequestException } from '@nestjs/common';
import { scopedEntity } from '../../../common/utils/entity-scope.utils.js';
import type { LegalEntitiesService } from '../../../legal-entities/legal-entities.service.js';
import type { Scope } from '../../../shared/interfaces/auth.interface.js';

/**
 * The one legal entity a document is made for: the user's own; the main administrator — the one he chose, or the only
 * one there is (several and none chosen — 400 with `message`).
 */
export async function oneEntity(
  legalEntities: Pick<LegalEntitiesService, 'all'>,
  scope: Scope,
  requested: string | null,
  message: string,
): Promise<string> {
  const chosen = scopedEntity(scope, requested);
  if (chosen) return chosen;
  const all = await legalEntities.all(null);
  if (all.length !== 1) throw new BadRequestException(message);
  return all[0].id;
}
