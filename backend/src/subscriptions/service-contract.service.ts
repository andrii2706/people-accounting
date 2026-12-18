import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, IsNull, type Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { PDF_MIME } from '../common/constants/mime.constants.js';
import { sha256 } from '../common/utils/hash.utils.js';
import { keepSignature } from '../documents/utils/signed-document.utils.js';
import { KepVerifierService } from '../kep/kep-verifier.service.js';
import { matchesSignatureName } from '../kep/utils/person-name.utils.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { UploadGuardService } from '../security/upload-guard.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type { KepCheck } from '../shared/interfaces/kep.interface.js';
import type {
  SellerDetails,
  ServiceContractParty,
  ServiceContractView,
} from '../shared/interfaces/subscription.interface.js';
import { StorageService } from '../storage/storage.service.js';
import { BillingSettings } from './billing-settings.entity.js';
import { ContractMailService } from './contract-mail.service.js';
import { HeadSignerService } from './head-signer.service.js';
import { OfferGateService } from './offer-gate.service.js';
import { ServiceContract } from './service-contract.entity.js';
import { BILLING_SETTINGS_ID, PDF_MAGIC, SERVICE_CONTRACT_MAX_BYTES } from './subscriptions.constants.js';

type UploadedPdf = { buffer: Buffer; originalname?: string; size?: number } | undefined;

/**
 * The bilateral service contract (instead of the public offer): the vendor uploads the final PDF and then the
 * detached KEP signatures of both parties, each checked against exactly those stored bytes — the customer's by its
 * head, the vendor's by the signer in the seller's requisites. The second valid signature makes it SIGNED, switches
 * the legal entity to CONTRACT and queues the letter to the vendor — in one transaction.
 */
@Injectable()
export class ServiceContractService {
  constructor(
    @InjectRepository(ServiceContract) private readonly contracts: Repository<ServiceContract>,
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    @InjectRepository(BillingSettings) private readonly settings: Repository<BillingSettings>,
    private readonly kep: KepVerifierService,
    private readonly heads: HeadSignerService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly uploads: UploadGuardService,
    private readonly contractMail: ContractMailService,
    private readonly gate: OfferGateService,
  ) {}

  async list(): Promise<ServiceContractView[]> {
    const [rows, entities] = await Promise.all([
      this.contracts.find({ order: { createdAt: 'DESC' } }),
      this.entities.find({ select: { id: true, shortName: true, fullName: true, edrpou: true, headName: true } }),
    ]);
    const byId = new Map(entities.map((e) => [e.id, e]));
    return rows.map((c) => this.view(c, byId.get(c.legalEntityId)));
  }

  /** Step 1: the final PDF of the contract — only PDF, stored as uploaded (write-once). */
  async create(
    dto: { legalEntityId: string; number: string; date: string },
    file: UploadedPdf,
    by: AuthUser,
  ): Promise<ServiceContractView> {
    const pdf = this.assertPdf(file);
    const entity = await this.entities.findOneBy({ id: dto.legalEntityId });
    if (!entity) throw new NotFoundException('Юрособу не знайдено');
    const number = dto.number.trim();
    if (await this.contracts.existsBy({ legalEntityId: entity.id, number })) {
      throw new ConflictException(`Договір № ${number} з цією юрособою вже додано`);
    }
    await this.uploads.assertSafe(pdf, file?.originalname || 'dohovir.pdf', 'proof', { user: by });
    const row = this.contracts.create({
      legalEntityId: entity.id,
      number,
      date: dto.date,
      status: 'DRAFT',
      documentSha256: sha256(pdf),
      createdById: by.id,
    });
    row.id = randomUUID();
    row.documentKey = `contracts/${entity.id}/${row.id}.pdf`;
    await this.storage.put(row.documentKey, pdf, PDF_MIME);
    const saved = await this.contracts.save(row);
    await this.audit.log('service-contract', saved.id, 'CREATE', { number: [null, number] }, by);
    return this.view(saved, entity);
  }

  /**
   * «Скасувати» a contract not signed by both yet (a wrong PDF, number or date): the row goes, so its number is free
   * again. Its files stay in the write-once storage, unused. A SIGNED contract is never cancelled here.
   */
  async cancel(id: string, by: AuthUser): Promise<void> {
    const contract = await this.contracts.findOneBy({ id });
    if (!contract) throw new NotFoundException('Договір не знайдено');
    const removed = await this.contracts.delete({ id, status: 'DRAFT' });
    if (!removed.affected) throw new ConflictException('Договір уже підписано обома сторонами — його не скасувати');
    await this.audit.log('service-contract', id, 'DELETE', { number: [contract.number, null] }, by);
  }

  /** Steps 2 and 3: a party's .p7s, verified against the stored PDF; the second one signs the contract. */
  async addSignature(
    id: string,
    party: ServiceContractParty,
    file: UploadedPdf,
    by: AuthUser,
  ): Promise<ServiceContractView> {
    const contract = await this.contracts.findOneBy({ id });
    if (!contract) throw new NotFoundException('Договір не знайдено');
    const field = party === 'customer' ? 'customerSignatureKey' : 'vendorSignatureKey';
    if (contract.status !== 'DRAFT' || contract[field]) {
      throw new ConflictException(
        party === 'customer' ? 'Підпис замовника вже додано' : 'Підпис постачальника вже додано',
      );
    }
    if (!file?.buffer?.length) throw new BadRequestException('Додайте файл підпису (.p7s)');
    await this.uploads.assertSafe(file.buffer, file.originalname || `${party}.p7s`, 'signature', { user: by });
    const entity = await this.entities.findOneByOrFail({ id: contract.legalEntityId });
    const check = await this.kep.verify(await this.storage.get(contract.documentKey), file.buffer);
    if (party === 'customer') await this.heads.assertHead(entity, check.signer, 'Договір');
    else await this.assertVendorSigner(check);
    const key = await keepSignature(this.storage, `contracts/${entity.id}/${contract.id}.${party}`, check.der);
    // the signature and — when it is the second one — the completion, in one transaction: a failure leaves the
    // contract as it was, so the same upload can simply be repeated
    const signed = await this.contracts.manager.transaction(async (m) => {
      const marked = await m.update(
        ServiceContract,
        { id, status: 'DRAFT', [field]: IsNull() },
        { [field]: key, ...this.signer(party, check) },
      );
      if (!marked.affected) throw new ConflictException('Підпис цієї сторони вже додано');
      const fresh = await m.getRepository(ServiceContract).findOneByOrFail({ id });
      if (!fresh.customerSignatureKey || !fresh.vendorSignatureKey) return null;
      return { letterId: await this.complete(m, fresh, entity, by) };
    });
    if (signed) {
      this.gate.forget(entity.id);
      // never inline: a mail error must not fail the upload (the daily job retries)
      void this.contractMail.deliverSoon(signed.letterId);
    }
    return this.view(await this.contracts.findOneByOrFail({ id }), entity);
  }

  /** Both signatures are there: SIGNED, the legal entity on CONTRACT, the audit and the letter queued. */
  private async complete(
    m: EntityManager,
    contract: ServiceContract,
    entity: LegalEntity,
    by: AuthUser,
  ): Promise<string | null> {
    await m.update(ServiceContract, contract.id, { status: 'SIGNED', signedAt: new Date() });
    await m.update(LegalEntity, entity.id, { contractBasis: 'CONTRACT' });
    await this.audit.log(
      'service-contract',
      contract.id,
      'CONTRACT_SIGNED',
      { number: [null, contract.number], contractBasis: [entity.contractBasis, 'CONTRACT'] },
      by,
      m,
    );
    return this.contractMail.enqueue('CONTRACT', contract.id, m);
  }

  /** The vendor's signature: the signer in «Тарифи та реквізити», with the seller's code when the key has one. */
  private async assertVendorSigner(check: KepCheck) {
    const settings = await this.settings.findOneBy({ id: BILLING_SETTINGS_ID });
    const seller: Partial<SellerDetails> = settings?.seller ?? {};
    if (!seller.signerName?.trim()) {
      throw new BadRequestException('У реквізитах постачальника не вказано підписанта');
    }
    if (check.signer.edrpou && seller.code && check.signer.edrpou !== seller.code) {
      throw new BadRequestException(
        `Ключ належить іншій організації (код ${check.signer.edrpou}), а не постачальнику (${seller.code}).`,
      );
    }
    if (!matchesSignatureName(check.signer.fullName, seller.signerName)) {
      throw new BadRequestException(
        `Підписав «${check.signer.fullName}», а підписант постачальника — «${seller.signerName}».`,
      );
    }
  }

  private assertPdf(file: UploadedPdf): Buffer {
    const buffer = file?.buffer;
    if (!buffer?.length || buffer.subarray(0, PDF_MAGIC.length).toString('latin1') !== PDF_MAGIC) {
      throw new BadRequestException('Договір приймаємо лише у PDF');
    }
    if (buffer.length > SERVICE_CONTRACT_MAX_BYTES) throw new BadRequestException('Файл більший за 10 МБ');
    return buffer;
  }

  private signer(party: ServiceContractParty, check: KepCheck): Partial<ServiceContract> {
    const fields = {
      SignerName: check.signer.fullName.slice(0, 300),
      SignerIssuer: check.signer.issuer.slice(0, 500),
      KepLevel: check.level,
    };
    return Object.fromEntries(Object.entries(fields).map(([k, v]) => [`${party}${k}`, v]));
  }

  private view(
    c: ServiceContract,
    e?: Pick<LegalEntity, 'shortName' | 'fullName' | 'edrpou' | 'headName'>,
  ): ServiceContractView {
    return {
      id: c.id,
      legalEntityId: c.legalEntityId,
      entityName: e ? e.shortName || e.fullName : '',
      edrpou: e?.edrpou ?? '',
      headName: e?.headName ?? '',
      number: c.number,
      date: c.date,
      status: c.status,
      customerSigned: !!c.customerSignatureKey,
      vendorSigned: !!c.vendorSignatureKey,
      customerSignerName: c.customerSignerName,
      vendorSignerName: c.vendorSignerName,
      signedAt: c.signedAt,
    };
  }
}
