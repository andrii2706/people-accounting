import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { P7S_MIME, TEXT_MIME } from '../common/constants/mime.constants.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import type { ModuleOffersAnswer, OfferFileKind } from '../platform/contracts/session.js';
import { StorageService } from '../storage/storage.service.js';
import { OfferSignature } from '../subscriptions/offer-signature.entity.js';
import { TERMS_VERSION } from '../subscriptions/terms.constants.js';
import { INTEGRATION_MODULE } from './integration.constants.js';
import { offerStatus } from './utils/offer-status.utils.js';

/** The offer of the module as the main administrator of the portal sees it. */
@Injectable()
export class IntegrationService {
  constructor(
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    @InjectRepository(OfferSignature) private readonly signatures: Repository<OfferSignature>,
    private readonly storage: StorageService,
  ) {}

  async offers(codes: string[]): Promise<ModuleOffersAnswer> {
    const entities = codes.length
      ? await this.entities.find({ where: { edrpou: In(codes) }, select: { id: true, edrpou: true } })
      : [];
    const last = await this.lastSigned(entities.map((e) => e.id));
    const byCode = new Map(entities.map((e) => [e.edrpou, e.id]));
    return {
      module: INTEGRATION_MODULE,
      currentVersion: TERMS_VERSION,
      companies: codes.map((code) => {
        const id = byCode.get(code);
        return offerStatus(code, !!id, (id && last.get(id)) || null, TERMS_VERSION);
      }),
    };
  }

  /** The text the head signed (exactly as signed) or his signature — of the last signed offer of the company. */
  async file(code: string, kind: OfferFileKind): Promise<{ buffer: Buffer; name: string; type: string }> {
    const entity = await this.entities.findOne({ where: { edrpou: code }, select: { id: true, edrpou: true } });
    const row = entity ? (await this.lastSigned([entity.id])).get(entity.id) : undefined;
    if (!row?.signatureKey) throw new NotFoundException('Підписаної оферти немає');
    const name = `Оферта ${code} ${row.termsVersion}.txt`;
    if (kind === 'document') return { buffer: Buffer.from(row.document, 'utf8'), name, type: TEXT_MIME };
    return { buffer: await this.storage.get(row.signatureKey), name: `${name}.p7s`, type: P7S_MIME };
  }

  /** The last signed offer of each legal entity (any edition). */
  private async lastSigned(ids: string[]): Promise<Map<string, OfferSignature>> {
    if (!ids.length) return new Map();
    const rows = await this.signatures.find({
      where: { legalEntityId: In(ids), status: 'SIGNED' },
      order: { signedAt: 'DESC' },
    });
    const last = new Map<string, OfferSignature>();
    for (const r of rows) if (!last.has(r.legalEntityId)) last.set(r.legalEntityId, r);
    return last;
  }
}
