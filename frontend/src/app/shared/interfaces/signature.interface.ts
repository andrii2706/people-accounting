/**
 * The structure check of a signature file: VALID — the document matches and ECDSA/RSA is verified
 * cryptographically; DIGEST_MATCH — the document matches. Neither covers the chain or the status — see KepStatus.
 */
export type SignatureVerification = 'VALID' | 'DIGEST_MATCH' | 'UNVERIFIED';

/**
 * The full KEP check (the same as the sign-up and the offer): VALID — the chain to a qualified provider and OCSP
 * «good»; UNKNOWN — the status could not be checked; INVALID — failed; NOT_CHECKED — not possible on the server.
 */
export type KepStatus = 'VALID' | 'UNKNOWN' | 'INVALID' | 'NOT_CHECKED';

export type KepOcspStatus = 'GOOD' | 'REVOKED' | 'UNAVAILABLE';

/** The latest full KEP check of a letter signature. */
export interface LetterSignatureCheck {
  status: KepStatus;
  level: 'QUALIFIED' | 'BASIC' | null;
  reason: string | null;
  /** Why the status is not VALID — ready for the user. */
  note: string | null;
  signerName: string;
  /** The qualified trust service provider. */
  provider: string;
  certificateSerial: string;
  chainOk: boolean | null;
  ocspStatus: KepOcspStatus | null;
  ocspAt: string | null;
  checkedAt: string;
}

export type SignatureMethod = 'WIDGET' | 'UPLOAD';

export interface SignerSummary {
  name: string;
  title: string;
  organization: string;
  edrpou: string;
  drfoMasked: string;
  issuer: string;
  certificateSerial: string;
  certificateValidFrom: string;
  certificateValidTo: string;
  signingTime: string | null;
  hasTimestamp: boolean;
  digestAlgorithm: string;
  signatureAlgorithm: string;
  verification: SignatureVerification;
  notes: string[];
}

export interface LetterSignature {
  id: string;
  letterId: string;
  documentSha256: string;
  fileSha256: string;
  fileSize: number;
  method: SignatureMethod;
  verification: SignatureVerification;
  signers: SignerSummary[];
  uploadedByName: string;
  createdAt: string;
  /** null — added before the full check existed («Перевірити ще раз» runs it). */
  check: LetterSignatureCheck | null;
}

/** E-signing state of a letter: frozen document and collected signatures. */
export interface SigningState {
  frozen: boolean;
  documentSha256: string | null;
  documentFilename: string | null;
  documentFrozenAt: string | null;
  signatures: LetterSignature[];
}

export interface SigningConfig {
  widget: { enabled: boolean; scriptUrl: string; frameUrl: string };
  verifyUrl: string;
}

/** Minimal description of the EndUser API from eusign.js that we use. */
export interface EndUserCertificate {
  infoEx?: { publicKeyType?: number; keyUsageType?: number };
}

export interface EndUserInstance {
  ReadPrivateKey(): Promise<EndUserCertificate[]>;
  SignData(
    data: Uint8Array,
    external: boolean,
    asBase64String: boolean,
    signAlgo?: number,
    previousSign?: string | null,
    signType?: number,
  ): Promise<string>;
  ResetPrivateKey?(): Promise<void>;
  destroy?(): void;
}

export interface EndUserConstructor {
  new (
    parentId: string,
    id: string,
    src: string,
    formType: number,
    formParams?: unknown,
  ): EndUserInstance;
  FormType?: Record<string, number>;
  SignAlgo?: Record<string, number>;
  SignType?: Record<string, number>;
}

export type SigningMode = 'widget' | 'upload';

/** `window` with the IIT library loaded (eusign.js defines a global EndUser). */
export interface WindowWithEndUser {
  EndUser?: EndUserConstructor;
}
