import type { KepLevel, KepOcspStatus, KepReason, KepStatus } from './kep.interface.js';

export type SignatureVerification =
  /** The document matches, the signature is cryptographically valid (ECDSA/RSA). */
  | 'VALID'
  /** Документ збігається з підписаним (хеш), сам підпис ДСТУ 4145 перевіряється на czo.gov.ua. */
  | 'DIGEST_MATCH'
  /** Невідомий алгоритм — сервер не може нічого підтвердити. */
  | 'UNVERIFIED';

export type SignatureMethod = 'WIDGET' | 'UPLOAD';

/** Summary for one signer in a .p7s file (a file may contain several). */
export interface SignerSummary {
  name: string;
  title: string;
  organization: string;
  edrpou: string;
  /** RNOKPP of the key owner — last 4 digits only. */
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

export interface SignerCertificate {
  commonName: string;
  surname: string;
  givenName: string;
  title: string;
  organization: string;
  organizationUnit: string;
  /** EDRPOU of the organization (from organizationIdentifier or SubjectDirectoryAttributes). */
  edrpou: string;
  /** RNOKPP of the key owner — masked only, never stored in full. */
  drfoMasked: string;
  locality: string;
  issuer: string;
  serialNumber: string;
  validFrom: Date;
  validTo: Date;
  keyAlgorithm: string;
}

export interface ParsedSigner {
  digestAlgorithm: string;
  signatureAlgorithm: string;
  signingTime: Date | null;
  hasTimestamp: boolean;
  certificate: SignerCertificate | null;
  verification: SignatureVerification;
  /** Explanations for the user when something is wrong or the check is partial. */
  notes: string[];
}

export interface ParsedSignatureFile {
  /** DER bytes of the signature (normalized even if base64/PEM was uploaded). */
  der: Buffer;
  detached: boolean;
  signers: ParsedSigner[];
}

/** An ASN.1 value with a string inside (pkijs/asn1js objects are untyped here). */
export interface Asn1ValueBlock {
  valueBlock?: { value?: unknown };
}

/** The latest full KEP check of a letter signature (jkurwa: the chain to a qualified provider, OCSP). */
export interface LetterSignatureCheckView {
  status: KepStatus;
  level: KepLevel | null;
  reason: KepReason | null;
  /** Why the status is not VALID — for the user. */
  note: string | null;
  signerName: string;
  /** The qualified trust service provider. */
  provider: string;
  certificateSerial: string;
  chainOk: boolean | null;
  ocspStatus: KepOcspStatus | null;
  ocspAt: Date | null;
  checkedAt: Date;
}
