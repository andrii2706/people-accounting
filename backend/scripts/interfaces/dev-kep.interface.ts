/** Who a test key (not KEP) belongs to — written into the subject of its self-signed certificate. */
export interface DevIdentity {
  /** «ПРІЗВИЩЕ ІМ'Я ПО БАТЬКОВІ», as the ЄДР states the head. */
  fullName: string;
  /** organizationIdentifier «NTRUA-<edrpou>». */
  edrpou: string;
  /** serialNumber «TINUA-<drfo>» — a fictitious РНОКПП. */
  drfo: string;
  title: string;
  organization: string;
}

/** A test key ready to sign: kept in backend/.dev-kep/<name>.json between runs. */
export interface DevProfile {
  name: string;
  identity: DevIdentity;
  privateKey: CryptoKey;
  /** The self-signed certificate, DER. */
  certificate: Buffer;
  /** Created by this call (not read from disk). */
  created: boolean;
}

/** The file backend/.dev-kep/<name>.json. */
export interface StoredDevProfile {
  identity: DevIdentity;
  /** PKCS#8, base64. */
  privateKey: string;
  /** DER, base64. */
  certificate: string;
  notAfter: string;
}
