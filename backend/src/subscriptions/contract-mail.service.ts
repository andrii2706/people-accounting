import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import JSZip from 'jszip';
import { type EntityManager, In, IsNull, LessThan, Not, type Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { loadEnv } from '../config/env.js';
import { documentFileType } from '../documents/utils/signed-document.utils.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { MailService } from '../notifications/mail.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type {
  ContractMailStatus,
  VendorContractMail,
  VendorContractRow,
  VendorContractsView,
} from '../shared/interfaces/subscription.interface.js';
import { StorageService } from '../storage/storage.service.js';
import { User } from '../users/user.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { ContractMailOutbox } from './contract-mail-outbox.entity.js';
import { OfferSignature } from './offer-signature.entity.js';
import { BILLING_SETTINGS_ID, CONTRACT_MAIL_BATCH, CONTRACT_MAIL_MAX_ATTEMPTS } from './subscriptions.constants.js';
import {
  contractAttachments,
  contractFileNames,
  contractLetter,
  parseEmailList,
  shortMailError,
} from './utils/contract-mail.utils.js';

/** The columns of a signature this service reads: never the document text from the database. */
const SIGNATURE_COLUMNS = {
  id: true,
  legalEntityId: true,
  termsVersion: true,
  status: true,
  signerName: true,
  signerIssuer: true,
  kepLevel: true,
  signatureKey: true,
  signedAt: true,
} as const;

/**
 * Every offer signed with KEP goes to the vendor by e-mail: the document and its signature, byte for byte from the
 * storage. Through an outbox: the signing only queues the letter (in its own transaction), sending is tried right
 * after it and by the daily job, and a row is SENT only when the SMTP server accepted the letter.
 * Logs carry ids and statuses only — never the document, names or addresses.
 */
@Injectable()
export class ContractMailService {
  private readonly logger = new Logger(ContractMailService.name);
  private readonly env = loadEnv();

  constructor(
    @InjectRepository(ContractMailOutbox) private readonly outbox: Repository<ContractMailOutbox>,
    @InjectRepository(OfferSignature) private readonly signatures: Repository<OfferSignature>,
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(BillingSettings) private readonly settingsRepo: Repository<BillingSettings>,
    private readonly mail: MailService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** Queues the letter of a just signed offer — inside the transaction that marks it SIGNED; once per signature. */
  async queue(manager: EntityManager, signature: Pick<OfferSignature, 'id' | 'legalEntityId'>): Promise<string | null> {
    const repo = manager.getRepository(ContractMailOutbox);
    if (await repo.existsBy({ kind: 'OFFER', sourceId: signature.id, requestedById: IsNull() })) return null;
    const row = await repo.save(
      repo.create({ kind: 'OFFER', sourceId: signature.id, legalEntityId: signature.legalEntityId, status: 'PENDING' }),
    );
    return row.id;
  }

  /** The best-effort try right after the signing commits: never throws, the daily job retries. */
  async deliverSoon(id: string | null): Promise<void> {
    if (!id) return;
    try {
      await this.deliver(id);
    } catch (err) {
      this.logger.warn(`Contract mail ${id}: immediate try failed (${shortMailError(err)})`);
    }
  }

  /**
   * One try of one letter. Mail off or nobody to send to — the row waits as it is (no try counted). An SMTP error
   * or a missing file — a try counted; after the last one the row is FAILED and the alert goes once.
   */
  async deliver(id: string): Promise<ContractMailStatus> {
    const row = await this.outbox.findOneBy({ id });
    if (!row) throw new NotFoundException('Лист не знайдено');
    if (row.status === 'SENT' || row.attempts >= CONTRACT_MAIL_MAX_ATTEMPTS) return row.status;
    if (!this.mail.configured) return row.status;
    const to = await this.recipients();
    if (!to.length) {
      this.logger.warn(`Contract mail ${id}: no recipients (contractsEmails empty, no active vendor) — waits`);
      return row.status;
    }
    // claim the try: the daily job and the try after the signing never send one row twice
    const claimed = await this.outbox.update(
      { id, attempts: row.attempts, status: Not('SENT') },
      { attempts: row.attempts + 1 },
    );
    if (!claimed.affected) return (await this.outbox.findOneBy({ id }))?.status ?? row.status;
    const attempts = row.attempts + 1;
    try {
      const letter = await this.letter(row);
      const accepted = await this.mail.send(to, letter.subject, letter.text, letter.files);
      if (!accepted) {
        // the mail went off in between — the try does not count
        await this.outbox.update(id, { attempts: row.attempts });
        return row.status;
      }
      await this.outbox.update(id, { status: 'SENT', sentAt: new Date(), lastError: '' });
      this.logger.log(`Contract mail ${id} (${row.kind} ${row.sourceId}): SENT, attempt ${attempts}`);
      return 'SENT';
    } catch (err) {
      const failed = attempts >= CONTRACT_MAIL_MAX_ATTEMPTS;
      const lastError = shortMailError(err);
      await this.outbox.update(id, { status: failed ? 'FAILED' : 'PENDING', lastError });
      this.logger.warn(`Contract mail ${id}: attempt ${attempts} failed (${lastError})${failed ? ' — FAILED' : ''}`);
      if (failed) await this.alert({ id, legalEntityId: row.legalEntityId, attempts, lastError });
      return failed ? 'FAILED' : 'PENDING';
    }
  }

  /**
   * The daily job: retries the waiting letters (oldest first, at most 20 a run — the backfill must not flood the
   * mailbox) and sends the alerts that did not go out yet.
   */
  async run(): Promise<{ sent: number; waiting: number; failed: number; alerts: number }> {
    const due = await this.outbox.find({
      where: { status: In(['PENDING', 'FAILED']), attempts: LessThan(CONTRACT_MAIL_MAX_ATTEMPTS) },
      order: { createdAt: 'ASC' },
      take: CONTRACT_MAIL_BATCH,
    });
    let sent = 0;
    let failed = 0;
    if (due.length && !this.mail.configured) {
      this.logger.warn(`Contract mail: ${due.length} letter(s) wait — mail is not configured (SMTP_URL / MAIL_FROM)`);
    } else {
      for (const row of due) {
        const status = await this.deliver(row.id).catch(() => 'PENDING' as const);
        if (status === 'SENT') sent++;
        if (status === 'FAILED') failed++;
      }
    }
    let alerts = 0;
    for (const row of await this.outbox.find({ where: { status: 'FAILED', alertedAt: IsNull() } })) {
      if (await this.alert(row)) alerts++;
    }
    return { sent, waiting: await this.outbox.countBy({ status: 'PENDING' }), failed, alerts };
  }

  /**
   * «Надіслати ще раз»: a new letter of a signed offer (an earlier SENT stays in the history). A letter that still
   * waits is tried now instead of adding a second one. Audited.
   */
  async resend(signatureId: string, by: AuthUser): Promise<VendorContractRow> {
    const signature = await this.signed(signatureId);
    const waiting = await this.outbox.findOne({
      where: {
        kind: 'OFFER',
        sourceId: signatureId,
        status: 'PENDING',
        attempts: LessThan(CONTRACT_MAIL_MAX_ATTEMPTS),
      },
      order: { createdAt: 'DESC' },
    });
    const id =
      waiting?.id ??
      (
        await this.outbox.save(
          this.outbox.create({
            kind: 'OFFER',
            sourceId: signatureId,
            legalEntityId: signature.legalEntityId,
            status: 'PENDING',
            requestedById: by.id,
          }),
        )
      ).id;
    await this.audit.log('offer-signature', signatureId, 'SEND', { contractMail: [null, 'RESEND'] }, by);
    await this.deliverSoon(id);
    const view = await this.view();
    return view.rows.find((r) => r.legalEntityId === signature.legalEntityId)!;
  }

  /** «Завантажити договір»: a .zip with the signed document and its signature, as stored. Audited. */
  async download(signatureId: string, by: AuthUser): Promise<{ buffer: Buffer; filename: string }> {
    const signature = await this.signed(signatureId);
    const entity = await this.entities.findOneBy({ id: signature.legalEntityId });
    const { ext } = documentFileType(signature.signatureKey ?? '');
    const names = contractFileNames(entity?.edrpou ?? '', signature.termsVersion, ext);
    const [document, p7s] = await this.files(signature);
    const zip = new JSZip();
    zip.file(names.document, document);
    zip.file(names.signature, p7s);
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    await this.audit.log('offer-signature', signatureId, 'EXPORT', {}, by);
    return { buffer, filename: `${names.base}.zip` };
  }

  /** /vendor → «Підписки й рахунки»: the latest signed offer of every legal entity and its latest letter. */
  async view(): Promise<VendorContractsView> {
    const [entities, signed, to] = await Promise.all([
      this.entities.find({ select: { id: true, shortName: true, fullName: true, edrpou: true } }),
      this.signatures.find({ where: { status: 'SIGNED' }, select: SIGNATURE_COLUMNS, order: { signedAt: 'DESC' } }),
      this.recipients(),
    ]);
    const latest = new Map<string, OfferSignature>();
    for (const s of signed) if (!latest.has(s.legalEntityId)) latest.set(s.legalEntityId, s);
    const ids = [...latest.values()].map((s) => s.id);
    const letters = ids.length
      ? await this.outbox.find({ where: { kind: 'OFFER', sourceId: In(ids) }, order: { createdAt: 'DESC' } })
      : [];
    const mailOf = new Map<string, VendorContractMail>();
    for (const l of letters) {
      if (mailOf.has(l.sourceId)) continue;
      mailOf.set(l.sourceId, {
        status: l.status,
        attempts: l.attempts,
        sentAt: l.sentAt,
        lastError: l.lastError,
      });
    }
    const rows: VendorContractRow[] = entities
      .map((e) => {
        const s = latest.get(e.id);
        return {
          legalEntityId: e.id,
          entityName: e.shortName || e.fullName,
          edrpou: e.edrpou,
          signatureId: s?.id ?? null,
          termsVersion: s?.termsVersion ?? '',
          signedAt: s?.signedAt ?? null,
          signerName: s?.signerName ?? '',
          mail: s ? (mailOf.get(s.id) ?? null) : null,
        };
      })
      .sort((a, b) => a.entityName.localeCompare(b.entityName, 'uk'));
    const statuses = rows.map((r) => r.mail?.status);
    return {
      rows,
      noRecipients: to.length === 0,
      mailConfigured: this.mail.configured,
      failed: statuses.filter((s) => s === 'FAILED').length,
      pending: statuses.filter((s) => s === 'PENDING').length,
    };
  }

  /** «Пошта для підписаних договорів»; empty — every active vendor account. */
  async recipients(): Promise<string[]> {
    const settings = await this.settingsRepo.findOneBy({ id: BILLING_SETTINGS_ID });
    const own = parseEmailList(settings?.contractsEmails);
    if (own.length) return own;
    const vendors = await this.users.find({ where: { role: 'VENDOR', isActive: true }, select: { email: true } });
    return parseEmailList(vendors.map((v) => v.email).join(','));
  }

  private async letter(row: ContractMailOutbox) {
    const signature = await this.signatures.findOne({ where: { id: row.sourceId }, select: SIGNATURE_COLUMNS });
    if (!signature || signature.status !== 'SIGNED' || !signature.signedAt) {
      throw Object.assign(new Error('signature not signed'), { name: 'NotSigned' });
    }
    const entity = await this.entities.findOneBy({ id: signature.legalEntityId });
    if (!entity) throw Object.assign(new Error('legal entity not found'), { name: 'NoLegalEntity' });
    const [document, p7s] = await this.files(signature);
    const type = documentFileType(signature.signatureKey ?? '');
    const names = contractFileNames(entity.edrpou, signature.termsVersion, type.ext);
    return {
      ...contractLetter({
        legalEntityId: entity.id,
        entityName: entity.shortName || entity.fullName,
        edrpou: entity.edrpou,
        termsVersion: signature.termsVersion,
        signedAt: signature.signedAt,
        signerName: signature.signerName,
        signerIssuer: signature.signerIssuer,
        kepLevel: signature.kepLevel,
        appUrl: this.env.appUrl,
        documentId: signature.id,
        ext: type.ext,
      }),
      files: contractAttachments(names, document, p7s, type.mime),
    };
  }

  /** The stored document and its signature (`offers/<entity>/<id>.pdf` and `.pdf.p7s`; `.txt` before), byte for byte. */
  private async files(signature: Pick<OfferSignature, 'signatureKey'>): Promise<[Buffer, Buffer]> {
    const key = signature.signatureKey ?? '';
    if (!key.endsWith('.p7s')) throw Object.assign(new Error('no signature key'), { name: 'NoSignatureFile' });
    return Promise.all([this.storage.get(key.slice(0, -'.p7s'.length)), this.storage.get(key)]);
  }

  private async signed(signatureId: string): Promise<OfferSignature> {
    const signature = await this.signatures.findOne({ where: { id: signatureId }, select: SIGNATURE_COLUMNS });
    if (!signature) throw new NotFoundException('Підписаний договір не знайдено');
    if (signature.status !== 'SIGNED') throw new BadRequestException('Оферту ще не підписано');
    return signature;
  }

  /** The letter gave up: once to SECURITY_ALERT_EMAILS (true — sent and marked). Never throws. */
  private async alert(
    row: Pick<ContractMailOutbox, 'id' | 'legalEntityId' | 'attempts' | 'lastError'>,
  ): Promise<boolean> {
    const to = this.env.securityAlertEmails;
    if (!to.length) {
      this.logger.error(`Contract mail ${row.id}: FAILED, SECURITY_ALERT_EMAILS is empty — no alert`);
      return false;
    }
    try {
      const entity = await this.entities.findOneBy({ id: row.legalEntityId });
      const name = entity ? `${entity.shortName || entity.fullName}, ЄДРПОУ ${entity.edrpou}` : row.legalEntityId;
      const ok = await this.mail.send(
        to,
        `Увага: не вдалося надіслати підписаний договір (${name})`,
        `Лист постачальнику з підписаною офертою не надіслано після ${row.attempts} спроб.\n\n` +
          `Юрособа: ${name}\nОстання помилка: ${row.lastError || 'невідома'}\n\n` +
          'Перевірте налаштування пошти (SMTP_URL / MAIL_FROM) і натисніть «Надіслати ще раз»:\n' +
          `${this.env.appUrl}/vendor/subscriptions?entity=${row.legalEntityId}`,
      );
      if (ok) await this.outbox.update(row.id, { alertedAt: new Date() });
      return ok;
    } catch (err) {
      this.logger.error(`Contract mail ${row.id}: alert not sent (${shortMailError(err)})`);
      return false;
    }
  }
}
