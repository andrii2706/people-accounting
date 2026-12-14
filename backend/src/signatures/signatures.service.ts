import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import JSZip from 'jszip';
import { DataSource, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { loadEnv } from '../config/env.js';
import { LetterSignature } from '../letters/entities/letter-signature.entity.js';
import { LetterSignatureCheck } from '../letters/entities/letter-signature-check.entity.js';
import { OutgoingLetter } from '../letters/entities/outgoing-letter.entity.js';
import { documentMime, P7S_MIME } from '../common/constants/mime.constants.js';
import { KepVerifierService } from '../kep/kep-verifier.service.js';
import { LettersService } from '../letters/letters.service.js';
import { StorageService } from '../storage/storage.service.js';
import { DSTU_CHECK_ELSEWHERE_NOTE, parseAndVerifySignature, SignatureFileError } from './utils/cms.utils.js';
import type { AuthUser } from '../shared/interfaces/auth.interface.js';
import type {
  LetterSignatureCheckView,
  SignatureMethod,
  SignatureVerification,
} from '../shared/interfaces/signature.interface.js';
import { sha256 } from '../common/utils/hash.utils.js';
import { LETTER_KEP_NOTES, VERIFICATION_RANK } from './signatures.constants.js';
import { checkRow, checkView } from './utils/signature-check.utils.js';
import { signerSummary } from './utils/signature-summary.utils.js';
import { UploadGuardService } from '../security/upload-guard.service.js';

/**
 * Qualified e-signing of letters.
 *
 * Flow:
 *  1. "Freeze the document" — the .docx is generated once and stored (write-once) together with its SHA-256.
 *     From then on the letter is not editable and exactly this file is downloaded.
 *  2. The document is signed with any qualified e-signature tool: the IIT widget right in the app or an external
 *     program (Diia.Pidpys at id.gov.ua, czo.gov.ua/sign, «ІІТ Користувач ЦСК», Vchasno, M.E.Doc…)
 *     in CAdES format with a detached signature (.p7s).
 *  3. The server checks that the .p7s belongs to exactly this document (the structure, the hash), then runs the
 *     same full KEP check as the sign-up and the offer (KepVerifierService.inspect: the chain to a qualified
 *     provider, OCSP) and stores the file unchanged with that check. A refused chain or a revoked certificate
 *     refuses the upload; no answer of OCSP keeps the signature as «не вдалося перевірити статус» — to check again.
 *  4. The package handed to the TCK: document + all .p7s files.
 */
@Injectable()
export class SignaturesService {
  constructor(
    @InjectRepository(OutgoingLetter) private readonly letters: Repository<OutgoingLetter>,
    @InjectRepository(LetterSignature) private readonly signatures: Repository<LetterSignature>,
    @InjectRepository(LetterSignatureCheck) private readonly checks: Repository<LetterSignatureCheck>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly lettersService: LettersService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly uploads: UploadGuardService,
    private readonly kep: KepVerifierService,
  ) {}

  config() {
    const env = loadEnv();
    return {
      widget: {
        enabled: !!(env.signWidgetScriptUrl && env.signWidgetFrameUrl),
        scriptUrl: env.signWidgetScriptUrl,
        frameUrl: env.signWidgetFrameUrl,
      },
      verifyUrl: env.signVerifyUrl,
    };
  }

  private async letter(id: string) {
    const letter = await this.letters.findOneBy({ id });
    if (!letter) throw new NotFoundException('Лист не знайдено');
    return letter;
  }

  async freeze(id: string, user: AuthUser) {
    const letter = await this.letter(id);
    if (letter.documentKey) return this.state(id);

    const { buffer, filename } = await this.lettersService.document(id);
    const hash = sha256(buffer);
    const ext = /\.zip$/i.test(filename) ? 'zip' : 'docx';
    const key = `letters/${letter.year}/${letter.id}/document-${hash.slice(0, 16)}.${ext}`;
    if (!(await this.storage.exists(key))) await this.storage.put(key, buffer, documentMime(filename));

    await this.dataSource.transaction(async (m) => {
      const locked = await m
        .getRepository(OutgoingLetter)
        .createQueryBuilder('l')
        .setLock('pessimistic_write')
        .where('l.id = :id', { id })
        .getOne();
      if (!locked || locked.documentKey) return; // someone else froze it concurrently
      await m.getRepository(OutgoingLetter).update(id, {
        documentKey: key,
        documentSha256: hash,
        documentFilename: filename,
        documentFrozenAt: new Date(),
      });
      await this.audit.log('letter', id, 'UPDATE', { documentSha256: [null, hash] }, user, m);
    });
    return this.state(id);
  }

  /** Unfreeze (to fix data and regenerate) while there are no signatures yet. */
  async unfreeze(id: string, user: AuthUser) {
    const letter = await this.letter(id);
    if (!letter.documentKey) return this.state(id);
    if (letter.status === 'SENT') throw new BadRequestException('Лист уже надіслано');
    if (await this.signatures.countBy({ letterId: id })) {
      throw new BadRequestException('Документ уже підписано — скасувати фіксацію не можна');
    }
    await this.letters.update(id, {
      documentKey: null,
      documentSha256: null,
      documentFilename: null,
      documentFrozenAt: null,
    });
    await this.audit.log('letter', id, 'UPDATE', { documentSha256: [letter.documentSha256, null] }, user);
    return this.state(id);
  }

  frozenDocument(id: string) {
    return this.lettersService.frozenDocument(id);
  }

  async state(id: string) {
    const letter = await this.letter(id);
    const signatures = await this.signatures.find({ where: { letterId: id }, order: { createdAt: 'ASC' } });
    const latest = await this.latestChecks(id);
    return {
      frozen: !!letter.documentKey,
      documentSha256: letter.documentSha256,
      documentFilename: letter.documentFilename,
      documentFrozenAt: letter.documentFrozenAt,
      // null — signed before the full check existed: «Перевірити ще раз» runs it
      signatures: signatures.map(({ fileKey: _k, ...s }) => ({ ...s, check: latest.get(s.id) ?? null })),
    };
  }

  /** The latest full KEP check of every signature of the letter. */
  private async latestChecks(letterId: string): Promise<Map<string, LetterSignatureCheckView>> {
    const rows = await this.checks.find({ where: { letterId }, order: { checkedAt: 'ASC' } });
    return new Map(rows.map((r) => [r.signatureId, checkView(r)]));
  }

  async add(id: string, base64: string, method: SignatureMethod, user: AuthUser) {
    const { letter, buffer: document } = await this.frozenDocument(id);
    const file = Buffer.from(base64, 'base64');
    if (!file.length) throw new BadRequestException('Порожній файл підпису');
    await this.uploads.assertSafe(file, 'signature.p7s', 'signature', { user });

    let parsed;
    try {
      parsed = await parseAndVerifySignature(file, document);
    } catch (err) {
      if (err instanceof SignatureFileError) throw new BadRequestException(err.message);
      throw err;
    }

    const fileHash = sha256(parsed.der);
    if (await this.signatures.existsBy({ letterId: id, fileSha256: fileHash })) {
      throw new ConflictException('Цей файл підпису вже додано');
    }
    // the same full check as the sign-up and the offer; a definite «no» is not kept and not sent to the TCK
    const inspection = await this.kep.inspect(document, parsed.der);
    if (inspection.status === 'INVALID') {
      throw new BadRequestException(LETTER_KEP_NOTES[inspection.reason ?? 'badSignature']);
    }
    const signers = parsed.signers.map(signerSummary).map((s) =>
      // the full check passed — «check at czo.gov.ua» would only confuse
      inspection.status === 'VALID' ? { ...s, notes: s.notes.filter((n) => n !== DSTU_CHECK_ELSEWHERE_NOTE) } : s,
    );
    const verification = signers.reduce<SignatureVerification>(
      (worst, s) => (VERIFICATION_RANK[s.verification] < VERIFICATION_RANK[worst] ? s.verification : worst),
      'VALID',
    );

    const key = `letters/${letter.year}/${letter.id}/signature-${fileHash.slice(0, 16)}.p7s`;
    if (!(await this.storage.exists(key))) await this.storage.put(key, parsed.der, P7S_MIME);

    const saved = await this.dataSource.transaction(async (m) => {
      const row = await m.getRepository(LetterSignature).save(
        m.getRepository(LetterSignature).create({
          letterId: id,
          documentSha256: letter.documentSha256!,
          fileKey: key,
          fileSha256: fileHash,
          fileSize: parsed.der.length,
          method,
          verification,
          signers,
          uploadedById: user.id,
          uploadedByName: user.fullName,
        }),
      );
      const check = await m
        .getRepository(LetterSignatureCheck)
        .save(
          m
            .getRepository(LetterSignatureCheck)
            .create(checkRow(inspection, { letterId: id, signatureId: row.id, checkedById: user.id })),
        );
      await this.audit.log(
        'letter',
        id,
        'SIGN',
        {
          signers: [null, signers.map((s) => s.name).join(', ')],
          verification: [null, verification],
          kepCheck: [null, inspection.status],
          method: [null, method],
        },
        user,
        m,
      );
      return Object.assign(row, { check: checkView(check) });
    });
    const { fileKey: _k, ...result } = saved;
    return result;
  }

  /**
   * «Перевірити ще раз»: the full KEP check of a kept signature now (OCSP answers again, the ЦЗО list is back, or a
   * signature from before the full check). A new row each time — the signature and the earlier checks stay.
   */
  async recheck(letterId: string, signatureId: string, user: AuthUser): Promise<LetterSignatureCheckView> {
    const sig = await this.signatures.findOneBy({ id: signatureId, letterId });
    if (!sig) throw new NotFoundException('Підпис не знайдено');
    const { buffer: document } = await this.frozenDocument(letterId);
    const previous = (await this.latestChecks(letterId)).get(signatureId)?.status ?? null;
    const inspection = await this.kep.inspect(document, await this.storage.get(sig.fileKey));
    const check = await this.dataSource.transaction(async (m) => {
      const row = await m
        .getRepository(LetterSignatureCheck)
        .save(
          m
            .getRepository(LetterSignatureCheck)
            .create(checkRow(inspection, { letterId, signatureId, checkedById: user.id })),
        );
      await this.audit.log('letter', letterId, 'UPDATE', { kepCheck: [previous, inspection.status] }, user, m);
      return row;
    });
    return checkView(check);
  }

  async signatureFile(letterId: string, signatureId: string) {
    const sig = await this.signatures.findOneBy({ id: signatureId, letterId });
    if (!sig) throw new NotFoundException('Підпис не знайдено');
    const { filename } = await this.frozenDocument(letterId);
    return { buffer: await this.storage.get(sig.fileKey), filename: `${filename}.p7s` };
  }

  signedAttachments(letterId: string) {
    return this.lettersService.signedAttachments(letterId);
  }

  /** ZIP: document + signatures + description — to hand over to the TCK by any channel. */
  async signedPackage(letterId: string) {
    const attachments = await this.signedAttachments(letterId);
    if (!attachments) throw new BadRequestException('Документ ще не підписано');
    const letter = await this.letter(letterId);
    const sigs = await this.signatures.find({ where: { letterId }, order: { createdAt: 'ASC' } });

    const zip = new JSZip();
    for (const a of attachments) zip.file(a.filename, a.content);
    const lines = [
      `Лист вих. № ${letter.number} від ${letter.date}`,
      `Документ: ${letter.documentFilename}`,
      `SHA-256: ${letter.documentSha256}`,
      '',
      'Підписи (CAdES, окремий файл .p7s):',
      ...sigs.flatMap((s) =>
        s.signers.map(
          (p) =>
            `  • ${p.name}${p.title ? `, ${p.title}` : ''}${p.organization ? `, ${p.organization}` : ''}` +
            `${p.signingTime ? ` — ${p.signingTime}` : ''} (${p.signatureAlgorithm})`,
        ),
      ),
      '',
      `Перевірити підпис: ${loadEnv().signVerifyUrl}`,
    ];
    zip.file('Підписи.txt', lines.join('\r\n'));
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const safe = letter.number.replace(/[\\/:*?"<>|]/g, '-');
    return { buffer, filename: `Лист ${safe} (підписаний).zip` };
  }
}
