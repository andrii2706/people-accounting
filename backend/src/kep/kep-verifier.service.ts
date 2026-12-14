import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { loadEnv } from '../config/env.js';
import type { KepCheck, KepInspection, KepSigner } from '../shared/interfaces/kep.interface.js';
import { normalizeSignatureFile, parseAndVerifySignature, SignatureFileError } from '../signatures/utils/cms.utils.js';
import { DstuVerifier, KepRefusal } from './dstu-verifier.js';
import { KEP_NOT_CONFIGURED, KEP_NOT_CONFIGURED_MESSAGE } from './kep.constants.js';
import { certificateFullName } from './utils/person-name.utils.js';

/**
 * Check of a qualified e-signature that identifies a person (the sign-up of a company, the offer).
 *
 * The signature IS the proof of who acts, so the check covers the chain to a qualified provider and the
 * certificate status (`verify` refuses, `inspect` reports — the same check for the signatures under letters):
 *  • KEP_VERIFIER=dstu — the open-source jkurwa (DSTU 4145): chain to the ЦЗО list, key usage, OCSP;
 *  • KEP_VERIFIER=basic — structure, hash, ECDSA/RSA without the chain — local development only
 *    (env.ts refuses it in production);
 *  • not set — `available` is false: the sign-up is off and the offer is not required.
 */
@Injectable()
export class KepVerifierService {
  private readonly env = loadEnv();
  private dstu: DstuVerifier | null = null;

  get available(): boolean {
    return this.env.kepVerifier !== '';
  }

  get level() {
    return this.env.kepVerifier === 'basic' ? 'BASIC' : 'QUALIFIED';
  }

  /** The detached signature `file` (.p7s: DER, base64 or PEM) of exactly `document`, one signer. */
  async verify(document: Buffer, file: Buffer): Promise<KepCheck> {
    if (!this.available) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: KEP_NOT_CONFIGURED,
        message: KEP_NOT_CONFIGURED_MESSAGE,
      });
    }
    let der: Buffer;
    try {
      der = normalizeSignatureFile(file);
    } catch {
      throw new BadRequestException('Не вдалося прочитати файл підпису — оберіть файл .p7s');
    }
    const signer =
      this.env.kepVerifier === 'dstu' ? await this.viaDstu(document, der) : await this.basic(document, der);
    if (!signer.fullName.trim()) throw new BadRequestException('У сертифікаті підписувача немає імені');
    return { signer, level: this.level, der };
  }

  private async basic(document: Buffer, der: Buffer): Promise<KepSigner> {
    try {
      const parsed = await parseAndVerifySignature(der, document);
      if (parsed.signers.length !== 1) throw new SignatureFileError('Потрібен рівно один підпис — керівника');
      const [s] = parsed.signers;
      if (!s.certificate) throw new SignatureFileError('У файлі підпису немає сертифіката підписувача');
      if (s.verification === 'UNVERIFIED') throw new SignatureFileError(s.notes[0] ?? 'Підпис не перевірено');
      if (s.certificate.validTo < new Date() || s.certificate.validFrom > new Date()) {
        throw new SignatureFileError('Сертифікат підписувача недійсний за строком');
      }
      return {
        fullName: certificateFullName(s.certificate),
        edrpou: s.certificate.edrpou,
        drfoMasked: s.certificate.drfoMasked,
        issuer: s.certificate.issuer,
        serial: s.certificate.serialNumber,
        signedAt: s.signingTime,
      };
    } catch (err) {
      if (err instanceof SignatureFileError) throw new BadRequestException(err.message);
      throw err;
    }
  }

  /**
   * The same full check for a signature that is kept whatever the outcome (the letters): it never throws for
   * the signature itself, it reports. VALID only when the chain to a qualified provider is built and the provider
   * confirms the certificate («good») — whatever KEP_OCSP says, no answer is UNKNOWN, not VALID.
   * `der` — the signature already normalized (DER).
   */
  async inspect(document: Buffer, der: Buffer): Promise<KepInspection> {
    const checkedAt = new Date();
    const none = { level: null, signer: null, chainOk: null, ocsp: null, checkedAt };
    if (!this.available) return { ...none, status: 'NOT_CHECKED', reason: 'notConfigured' };
    if (this.env.kepVerifier !== 'dstu') return { ...none, status: 'NOT_CHECKED', reason: 'basic' };
    try {
      const { signer, ocsp } = await this.dstuVerifier().check(document, der);
      const reason = ocsp.status === 'REVOKED' ? 'revoked' : ocsp.status === 'UNAVAILABLE' ? 'ocspUnavailable' : null;
      const status = ocsp.status === 'GOOD' ? 'VALID' : ocsp.status === 'REVOKED' ? 'INVALID' : 'UNKNOWN';
      return { status, level: 'QUALIFIED', signer, chainOk: true, ocsp, reason, checkedAt };
    } catch (err) {
      if (err instanceof ServiceUnavailableException) return { ...none, status: 'UNKNOWN', reason: 'noCaList' };
      if (!(err instanceof KepRefusal)) throw err;
      // jkurwa knows DSTU 4145 only; several signers in one file are not checked one by one
      if (err.kind === 'unsupported' || err.kind === 'oneSigner') {
        return { ...none, status: 'NOT_CHECKED', reason: err.kind };
      }
      if (err.kind === 'ocspUnavailable') return { ...none, status: 'UNKNOWN', reason: err.kind };
      return { ...none, status: 'INVALID', chainOk: err.kind === 'notQualified' ? false : null, reason: err.kind };
    }
  }

  private viaDstu(document: Buffer, der: Buffer): Promise<KepSigner> {
    return this.dstuVerifier().verify(document, der);
  }

  private dstuVerifier(): DstuVerifier {
    this.dstu ??= new DstuVerifier({
      caUrl: this.env.kepCaUrl,
      caFile: this.env.kepCaFile,
      ocsp: this.env.kepOcsp,
    });
    return this.dstu;
  }
}
