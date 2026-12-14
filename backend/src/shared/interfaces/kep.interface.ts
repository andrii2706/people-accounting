/** The owner of a qualified e-signature as the certificate states him. */
export interface KepSigner {
  /** «ПЕТРЕНКО ІВАН ІВАНОВИЧ» / «Петренко Іван Іванович» — as in the certificate. */
  fullName: string;
  /** EDRPOU of the organization in the certificate (keys of an employee); '' — a personal key. */
  edrpou: string;
  /** RNOKPP of the owner — masked only («••••••1234»). */
  drfoMasked: string;
  /** Who issued the certificate (the qualified provider). */
  issuer: string;
  serial: string;
  /** Signing time from the timestamp / the signature; null — not stated. */
  signedAt: Date | null;
}

/**
 * QUALIFIED — checked with jkurwa: the signature, the chain to a qualified provider (ЦЗО), the status (OCSP);
 * BASIC — only the structure, the hash and ECDSA/RSA (no chain) — development only.
 */
export type KepLevel = 'QUALIFIED' | 'BASIC';

export interface KepCheck {
  signer: KepSigner;
  level: KepLevel;
  /** The signature as DER — stored unchanged as the proof. */
  der: Buffer;
}

/** The certificate status from the provider: good, revoked (or «unknown» to it), no answer. */
export type KepOcspStatus = 'GOOD' | 'REVOKED' | 'UNAVAILABLE';

export interface KepOcspCheck {
  status: KepOcspStatus;
  /** When the provider vouched for the status (OCSP thisUpdate); null — no answer. */
  at: Date | null;
}

/**
 * The outcome of a full KEP check of a stored signature (letters):
 *  • VALID — the signature, the chain to a qualified provider and the status (OCSP «good») — «Підпис дійсний»;
 *  • UNKNOWN — the signature is fine so far, but the status could not be checked (OCSP or the ЦЗО list are down);
 *  • INVALID — the chain, the signature or the status failed;
 *  • NOT_CHECKED — the full check is not possible here (not configured, BASIC mode, ECDSA/RSA, several signers).
 */
export type KepStatus = 'VALID' | 'UNKNOWN' | 'INVALID' | 'NOT_CHECKED';

/** Why a check is not VALID — a code, the text is chosen by the caller. */
export type KepReason =
  | 'notConfigured'
  | 'basic'
  | 'unsupported'
  | 'oneSigner'
  | 'notSigned'
  | 'noCert'
  | 'otherDocument'
  | 'badSignature'
  | 'notQualified'
  | 'revoked'
  | 'ocspUnavailable'
  | 'noCaList';

export interface KepInspection {
  status: KepStatus;
  /** null — nothing was checked beyond the structure. */
  level: KepLevel | null;
  signer: KepSigner | null;
  /** The chain to a qualified provider: true — built, false — refused, null — not checked. */
  chainOk: boolean | null;
  ocsp: KepOcspCheck | null;
  reason: KepReason | null;
  checkedAt: Date;
}
