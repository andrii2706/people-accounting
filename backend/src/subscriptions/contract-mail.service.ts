import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import JSZip from 'jszip';
import { type EntityManager, In, IsNull, LessThan, Not, type Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { loadEnv } from '../config/env.js';
import { documentFileType, signedDocumentKey } from '../documents/utils/signed-document.utils.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { MailService } from '../notifications/mail.service.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import { SignupRequest } from '../signup/signup-request.entity.js';
import type {
  ContractMailKind,
  ContractMailStatus,
  ContractSource,
  VendorContractMail,
  VendorContractRow,
  VendorContractsView,
} from '../shared/interfaces/subscription.interface.js';
import { StorageService } from '../storage/storage.service.js';
import { User } from '../users/user.entity.js';
import { BillingSettings } from './billing-settings.entity.js';
import { ContractMailOutbox } from './contract-mail-outbox.entity.js';
import { OfferSignature } from './offer-signature.entity.js';
import { ServiceContract } from './service-contract.entity.js';
import {
  BILLING_SETTINGS_ID,
  CONTRACT_MAIL_AUDIT_ENTITY,
  CONTRACT_MAIL_BATCH,
  CONTRACT_MAIL_MAX_ATTEMPTS,
} from './subscriptions.constants.js';
import {
  contractAttachments,
  contractFileNames,
  contractLetter,
  parseEmailList,
  shortMailError,
} from './utils/contract-mail.utils.js';

/** lastError of a letter whose document was deleted. */
const DOCUMENT_GONE = 'Документ видалено';

/** The columns of a sign-up this service reads: never the statement text, the e-mail or the IP. */
const SIGNUP_COLUMNS = {
  id: true,
  status: true,
  legalEntityId: true,
  signerName: true,
  signerIssuer: true,
  kepLevel: true,
  signatureKey: true,
  completedAt: true,
} as const;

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
 * Every document signed with KEP goes to the vendor by e-mail — the sign-up statement, the offer acceptance, the
 * service contract: the document and its signature(s), byte for byte from the storage. Through an outbox: the signing only queues the letter (in its own transaction), sending is tried right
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
    @InjectRepository(SignupRequest) private readonly signups: Repository<SignupRequest>,
    @InjectRepository(ServiceContract) private readonly contracts: Repository<ServiceContract>,
    @InjectRepository(LegalEntity) private readonly entities: Repository<LegalEntity>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(BillingSettings) private readonly settingsRepo: Repository<BillingSettings>,
    private readonly mail: MailService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Queues the letter of a just signed document — inside the transaction that marks it signed (`manager`); once per
   * document. Returns the row to try after the commit, or null when it is queued already.
   */
  async enqueue(kind: ContractMailKind, sourceId: string, manager?: EntityManager): Promise<string | null> {
    const m = manager ?? this.outbox.manager;
    const source = await this.source(kind, sourceId, m);
    if (!source) throw Object.assign(new Error(`${kind} ${sourceId} is not signed`), { name: 'NotSigned' });
    const repo = m.getRepository(ContractMailOutbox);
    if (await repo.existsBy({ kind, sourceId, requestedById: IsNull() })) return null;
    const row = await repo.save(
      repo.create({ kind, sourceId, legalEntityId: source.legalEntityId, status: 'PENDING' }),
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
    if (await this.gone(row)) {
      // its document was deleted (with its legal entity): nothing to send, nobody to alarm
      await this.outbox.update(id, { status: 'FAILED', lastError: DOCUMENT_GONE, alertedAt: new Date() });
      this.logger.log(`Contract mail ${id} (${row.kind} ${row.sourceId}): the document is gone — closed`);
      return 'FAILED';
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
   * «Надіслати ще раз»: a new letter of a signed document (an earlier SENT stays in the history). A letter that
   * still waits is tried now instead of adding a second one. Audited.
   */
  async resend(kind: ContractMailKind, sourceId: string, by: AuthUser): Promise<VendorContractRow> {
    const source = await this.signedSource(kind, sourceId);
    const waiting = await this.outbox.findOne({
      where: {
        kind,
        sourceId,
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
            kind,
            sourceId,
            legalEntityId: source.legalEntityId,
            status: 'PENDING',
            requestedById: by.id,
          }),
        )
      ).id;
    await this.audit.log(CONTRACT_MAIL_AUDIT_ENTITY[kind], sourceId, 'SEND', { contractMail: [null, 'RESEND'] }, by);
    await this.deliverSoon(id);
    const view = await this.view();
    return view.rows.find((r) => r.kind === kind && r.sourceId === sourceId)!;
  }

  /** «Завантажити»: a .zip with the signed document and its signature(s), as stored. Audited. */
  async download(
    kind: ContractMailKind,
    sourceId: string,
    by: AuthUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const source = await this.signedSource(kind, sourceId);
    const entity = await this.entities.findOneBy({ id: source.legalEntityId });
    const names = this.names(source, entity?.edrpou ?? '');
    const [document, ...signatures] = await this.files(source);
    const zip = new JSZip();
    zip.file(names.document, document);
    signatures.forEach((signature, i) => zip.file(names.signatures[i], signature));
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    await this.audit.log(CONTRACT_MAIL_AUDIT_ENTITY[kind], sourceId, 'EXPORT', {}, by);
    return { buffer, filename: `${names.base}.zip` };
  }

  /**
   * /vendor → «Підписки й рахунки» → «Підписані документи»: per legal entity its approved sign-up statement(s), the
   * latest signed offer, its signed service contracts, and the latest letter of each; an entity with no signed offer
   * gets an empty OFFER row.
   */
  async view(): Promise<VendorContractsView> {
    const [entities, offers, signups, contracts, to] = await Promise.all([
      this.entities.find({ select: { id: true, shortName: true, fullName: true, edrpou: true } }),
      this.signatures.find({ where: { status: 'SIGNED' }, select: SIGNATURE_COLUMNS, order: { signedAt: 'DESC' } }),
      this.signups.find({ where: { status: 'APPROVED', legalEntityId: Not(IsNull()) }, select: SIGNUP_COLUMNS }),
      this.contracts.find({ where: { status: 'SIGNED' }, order: { signedAt: 'ASC' } }),
      this.recipients(),
    ]);
    const latestOffer = new Map<string, OfferSignature>();
    for (const o of offers) if (!latestOffer.has(o.legalEntityId)) latestOffer.set(o.legalEntityId, o);
    const ids = [...latestOffer.values(), ...signups, ...contracts].map((d) => d.id);
    const letters = ids.length
      ? await this.outbox.find({ where: { sourceId: In(ids) }, order: { createdAt: 'DESC' } })
      : [];
    const mailOf = new Map<string, VendorContractMail>();
    for (const l of letters) {
      const key = `${l.kind}:${l.sourceId}`;
      if (mailOf.has(key)) continue;
      mailOf.set(key, { status: l.status, attempts: l.attempts, sentAt: l.sentAt, lastError: l.lastError });
    }
    const mail = (kind: ContractMailKind, id: string) => mailOf.get(`${kind}:${id}`) ?? null;
    const rows: VendorContractRow[] = [...entities]
      .sort((x, y) => (x.shortName || x.fullName).localeCompare(y.shortName || y.fullName, 'uk'))
      .flatMap((e) => {
        const base = { legalEntityId: e.id, entityName: e.shortName || e.fullName, edrpou: e.edrpou };
        const offer = latestOffer.get(e.id);
        return [
          ...signups
            .filter((r) => r.legalEntityId === e.id)
            .map((r) => ({
              ...base,
              kind: 'SIGNUP' as const,
              sourceId: r.id,
              label: '',
              signedAt: r.completedAt,
              signerName: r.signerName,
              mail: mail('SIGNUP', r.id),
            })),
          {
            ...base,
            kind: 'OFFER' as const,
            sourceId: offer?.id ?? null,
            label: offer?.termsVersion ?? '',
            signedAt: offer?.signedAt ?? null,
            signerName: offer?.signerName ?? '',
            mail: offer ? mail('OFFER', offer.id) : null,
          },
          ...contracts
            .filter((c) => c.legalEntityId === e.id)
            .map((c) => ({
              ...base,
              kind: 'CONTRACT' as const,
              sourceId: c.id,
              label: c.number,
              signedAt: c.signedAt,
              signerName: `${c.customerSignerName} · ${c.vendorSignerName}`,
              mail: mail('CONTRACT', c.id),
            })),
        ];
      });
    const statuses = rows.map((r) => r.mail?.status);
    return {
      rows,
      noRecipients: to.length === 0,
      mailConfigured: this.mail.configured,
      failed: statuses.filter((st) => st === 'FAILED').length,
      pending: statuses.filter((st) => st === 'PENDING').length,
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
    const source = await this.source(row.kind, row.sourceId);
    if (!source) throw Object.assign(new Error('document not signed'), { name: 'NotSigned' });
    const entity = await this.entities.findOneBy({ id: source.legalEntityId });
    if (!entity) throw Object.assign(new Error('legal entity not found'), { name: 'NoLegalEntity' });
    const [document, ...signatures] = await this.files(source);
    const type = documentFileType(source.documentKey);
    return {
      ...contractLetter({
        kind: source.kind,
        legalEntityId: entity.id,
        entityName: entity.shortName || entity.fullName,
        edrpou: entity.edrpou,
        label: source.label,
        signedAt: source.signedAt,
        signerName: source.signerName,
        signerIssuer: source.signerIssuer,
        kepLevel: source.kepLevel,
        appUrl: this.env.appUrl,
        documentId: source.id,
        ext: type.ext,
      }),
      files: contractAttachments(this.names(source, entity.edrpou), document, signatures, type.mime),
    };
  }

  private names(source: ContractSource, edrpou: string) {
    return contractFileNames(source.kind, {
      edrpou,
      label: source.label,
      ext: documentFileType(source.documentKey).ext,
    });
  }

  /** The stored document and its signature(s), byte for byte — never rebuilt from the database. */
  private files(source: ContractSource): Promise<Buffer[]> {
    if (!source.documentKey || !source.signatureKeys.length || source.signatureKeys.some((k) => !k.endsWith('.p7s'))) {
      throw Object.assign(new Error('no signature key'), { name: 'NoSignatureFile' });
    }
    return Promise.all([source.documentKey, ...source.signatureKeys].map((key) => this.storage.get(key)));
  }

  /** A signed document of any kind; null — none, or not signed (yet). Reads no document text from the database. */
  private async source(kind: ContractMailKind, id: string, manager?: EntityManager): Promise<ContractSource | null> {
    const m = manager ?? this.outbox.manager;
    if (kind === 'OFFER') {
      const s = await m.getRepository(OfferSignature).findOne({ where: { id }, select: SIGNATURE_COLUMNS });
      if (!s || s.status !== 'SIGNED' || !s.signedAt || !s.signatureKey) return null;
      return {
        kind,
        id,
        legalEntityId: s.legalEntityId,
        label: s.termsVersion,
        signedAt: s.signedAt,
        signerName: s.signerName,
        signerIssuer: s.signerIssuer,
        kepLevel: s.kepLevel,
        documentKey: signedDocumentKey(s.signatureKey),
        signatureKeys: [s.signatureKey],
      };
    }
    if (kind === 'SIGNUP') {
      const r = await m.getRepository(SignupRequest).findOne({ where: { id }, select: SIGNUP_COLUMNS });
      if (!r || r.status !== 'APPROVED' || !r.legalEntityId || !r.signatureKey || !r.completedAt) return null;
      return {
        kind,
        id,
        legalEntityId: r.legalEntityId,
        label: '',
        signedAt: r.completedAt,
        signerName: r.signerName,
        signerIssuer: r.signerIssuer,
        kepLevel: r.kepLevel,
        documentKey: signedDocumentKey(r.signatureKey),
        signatureKeys: [r.signatureKey],
      };
    }
    const c = await m.getRepository(ServiceContract).findOneBy({ id });
    if (!c || c.status !== 'SIGNED' || !c.signedAt || !c.customerSignatureKey || !c.vendorSignatureKey) return null;
    return {
      kind,
      id,
      legalEntityId: c.legalEntityId,
      label: c.number,
      signedAt: c.signedAt,
      signerName: `${c.customerSignerName} · ${c.vendorSignerName}`,
      signerIssuer: [...new Set([c.customerSignerIssuer, c.vendorSignerIssuer].filter(Boolean))].join(' · '),
      kepLevel: c.customerKepLevel === c.vendorKepLevel ? c.customerKepLevel : null,
      documentKey: c.documentKey,
      signatureKeys: [c.customerSignatureKey, c.vendorSignatureKey],
    };
  }

  /** The document of the letter no longer exists (deleted with its legal entity). */
  private async gone(row: Pick<ContractMailOutbox, 'kind' | 'sourceId'>): Promise<boolean> {
    const id = row.sourceId;
    const exists =
      row.kind === 'OFFER'
        ? await this.signatures.existsBy({ id })
        : row.kind === 'SIGNUP'
          ? await this.signups.existsBy({ id })
          : await this.contracts.existsBy({ id });
    return !exists;
  }

  /** For the vendor's actions: a signed document, or 404 / 400 with the reason. */
  private async signedSource(kind: ContractMailKind, id: string): Promise<ContractSource> {
    const source = await this.source(kind, id);
    if (source) return source;
    if (await this.gone({ kind, sourceId: id })) throw new NotFoundException('Підписаний документ не знайдено');
    throw new BadRequestException('Документ ще не підписано');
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
        `Увага: не вдалося надіслати підписаний документ (${name})`,
        `Лист постачальнику з підписаним документом не надіслано після ${row.attempts} спроб.\n\n` +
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
