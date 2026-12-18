import { BadRequestException, Injectable } from '@nestjs/common';
import { loadEnv } from '../config/env.js';
import { matchesSignatureName, samePerson } from '../kep/utils/person-name.utils.js';
import type { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service.js';
import type { KepSigner } from '../shared/interfaces/kep.interface.js';

/** Is the KEP signer the head of the legal entity? For the offer acceptance and the service contract alike. */
@Injectable()
export class HeadSignerService {
  private readonly env = loadEnv();

  constructor(private readonly legalEntities: LegalEntitiesService) {}

  /** The signer is the head: per the ЄДР when it answers, otherwise per the legal entity card. */
  async assertHead(
    entity: Pick<LegalEntity, 'edrpou' | 'headName'>,
    signer: KepSigner,
    what: 'Оферту' | 'Договір',
  ): Promise<void> {
    if (signer.edrpou && signer.edrpou !== entity.edrpou) {
      throw new BadRequestException(
        `Ключ належить іншій організації (код ${signer.edrpou}). Підпишіть ключем керівника цієї юрособи.`,
      );
    }
    const registryHead = this.env.companyRegistryUrl
      ? await this.legalEntities
          .lookup(entity.edrpou)
          .then((c) => c.headFullName)
          .catch(() => '')
      : '';
    const ok = registryHead
      ? samePerson(signer.fullName, registryHead)
      : matchesSignatureName(signer.fullName, entity.headName);
    if (!ok) {
      const head = registryHead || entity.headName || 'не вказано';
      throw new BadRequestException(
        `Підписав «${signer.fullName}», а керівник ${registryHead ? 'за ЄДР' : 'в картці юрособи'} — «${head}». ` +
          `${what} підписує керівник своїм КЕП.`,
      );
    }
  }
}
