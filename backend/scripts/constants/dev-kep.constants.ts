import { fileURLToPath } from 'node:url';
import type { DevIdentity } from '../interfaces/dev-kep.interface.js';

/** The test keys — git-ignored, never committed or printed. */
export const DEV_KEP_DIR = fileURLToPath(new URL('../../.dev-kep/', import.meta.url));

export const DEFAULT_DEV_PROFILE = 'demo';

/** The issuer of every test certificate: visibly not a qualified provider. */
export const DEV_KEP_ISSUER = 'ТЕСТОВИЙ надавач (не КЕП)';

/** A test certificate is valid this long; an expired profile is made again. */
export const DEV_KEP_VALID_DAYS = 730;

/** The heads of the fictitious companies of the fake ЄДР (scripts/fake-edr/server.mjs). */
export const DEV_PROFILE_PRESETS: Record<string, DevIdentity> = {
  demo: {
    fullName: 'ТЕСТЕНКО ТЕСТ ТЕСТОВИЧ',
    edrpou: '40000011',
    drfo: '4000000011',
    title: 'Директор',
    organization: 'ТОВ «ТЕСТОВА КОМПАНІЯ»',
  },
  /**
   * The same head with a personal key (Дія.Підпис and the like): no company code in the certificate, so the server
   * goes on to compare the person with the head per the ЄДР instead of refusing for another company's key.
   */
  personal: {
    fullName: 'ТЕСТЕНКО ТЕСТ ТЕСТОВИЧ',
    edrpou: '',
    drfo: '4000000011',
    title: '',
    organization: '',
  },
  other: {
    fullName: 'ІНШЕНКО ІНША ІВАНІВНА',
    edrpou: '40000077',
    drfo: '4000000077',
    title: 'Директор',
    organization: 'ТОВ «ІНША ТЕСТОВА КОМПАНІЯ»',
  },
};

export const DEFAULT_DEV_IDENTITY: DevIdentity = DEV_PROFILE_PRESETS[DEFAULT_DEV_PROFILE];

/** CMS / X.520 object identifiers used by the test signature. */
export const DEV_KEP_OID = {
  commonName: '2.5.4.3',
  surname: '2.5.4.4',
  serialNumber: '2.5.4.5',
  organization: '2.5.4.10',
  title: '2.5.4.12',
  givenName: '2.5.4.42',
  organizationIdentifier: '2.5.4.97',
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
} as const;
