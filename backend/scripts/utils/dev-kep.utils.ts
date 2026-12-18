/**
 * Test signatures for development and QA — NOT a qualified e-signature and no legal force.
 * One ECDSA P-256 key with a self-signed certificate per profile, kept in backend/.dev-kep/<profile>.json,
 * so the same «person» signs every time. The certificate subject carries what the server reads from a KEP
 * certificate: CN, SN, GN, title, O, organizationIdentifier «NTRUA-<edrpou>», serialNumber «TINUA-<drfo>».
 */
import * as asn1js from 'asn1js';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, randomInt, webcrypto } from 'node:crypto';
import { join } from 'node:path';
import * as pkijs from 'pkijs';
import {
  DEFAULT_DEV_IDENTITY,
  DEV_KEP_DIR,
  DEV_KEP_ISSUER,
  DEV_KEP_OID,
  DEV_KEP_VALID_DAYS,
  DEV_PROFILE_PRESETS,
} from '../constants/dev-kep.constants.js';
import type { DevIdentity, DevProfile, StoredDevProfile } from '../interfaces/dev-kep.interface.js';

const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const DAY_MS = 86_400_000;

pkijs.setEngine('node', new pkijs.CryptoEngine({ name: 'node', crypto: webcrypto as unknown as Crypto }));
const crypto = () => pkijs.getCrypto(true);

const profilePath = (name: string) => join(DEV_KEP_DIR, `${name}.json`);

/** «ТЕСТЕНКО ТЕСТ ТЕСТОВИЧ» → SN «ТЕСТЕНКО», GN «ТЕСТ ТЕСТОВИЧ» (the way Ukrainian KEP certificates split it). */
function splitName(fullName: string) {
  const [surname = '', ...rest] = fullName.trim().split(/\s+/);
  return { surname, givenName: rest.join(' ') };
}

const utf8 = (type: string, value: string) =>
  new pkijs.AttributeTypeAndValue({ type, value: new asn1js.Utf8String({ value }) });
const printable = (type: string, value: string) =>
  new pkijs.AttributeTypeAndValue({ type, value: new asn1js.PrintableString({ value }) });

function sameIdentity(a: DevIdentity, b: DevIdentity) {
  return (Object.keys(a) as (keyof DevIdentity)[]).every((k) => a[k] === b[k]);
}

function assertProfileName(name: string) {
  if (!/^[a-z0-9_-]{1,40}$/i.test(name)) throw new Error(`Profile name «${name}»: letters, digits, - or _ only`);
}

async function createCertificate(identity: DevIdentity, keys: CryptoKeyPair) {
  const { surname, givenName } = splitName(identity.fullName);
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = new asn1js.Integer({ value: randomInt(1, 2 ** 31 - 1) });
  cert.issuer.typesAndValues.push(utf8(DEV_KEP_OID.commonName, DEV_KEP_ISSUER));
  // an empty field is left out: a personal key states no organization and no company code
  const subject = [
    identity.fullName && utf8(DEV_KEP_OID.commonName, identity.fullName),
    surname && utf8(DEV_KEP_OID.surname, surname),
    givenName && utf8(DEV_KEP_OID.givenName, givenName),
    identity.title && utf8(DEV_KEP_OID.title, identity.title),
    identity.organization && utf8(DEV_KEP_OID.organization, identity.organization),
    identity.edrpou && utf8(DEV_KEP_OID.organizationIdentifier, `NTRUA-${identity.edrpou}`),
    identity.drfo && printable(DEV_KEP_OID.serialNumber, `TINUA-${identity.drfo}`),
  ];
  cert.subject.typesAndValues.push(...subject.filter((v): v is pkijs.AttributeTypeAndValue => !!v));
  cert.notBefore.value = new Date(Date.now() - DAY_MS);
  cert.notAfter.value = new Date(Date.now() + DEV_KEP_VALID_DAYS * DAY_MS);
  await cert.subjectPublicKeyInfo.importKey(keys.publicKey);
  await cert.sign(keys.privateKey, 'SHA-256');
  return cert;
}

async function createProfile(name: string, identity: DevIdentity): Promise<DevProfile> {
  const keys = (await crypto().generateKey(ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair;
  const cert = await createCertificate(identity, keys);
  const certificate = Buffer.from(cert.toSchema().toBER(false));
  const pkcs8 = Buffer.from(await crypto().exportKey('pkcs8', keys.privateKey));
  const stored: StoredDevProfile = {
    identity,
    privateKey: pkcs8.toString('base64'),
    certificate: certificate.toString('base64'),
    notAfter: cert.notAfter.value.toISOString(),
  };
  mkdirSync(DEV_KEP_DIR, { recursive: true });
  writeFileSync(profilePath(name), JSON.stringify(stored, null, 2), { mode: 0o600 });
  return { name, identity, privateKey: keys.privateKey, certificate, created: true };
}

function readStored(name: string): StoredDevProfile | null {
  if (!existsSync(profilePath(name))) return null;
  try {
    return JSON.parse(readFileSync(profilePath(name), 'utf8')) as StoredDevProfile;
  } catch {
    return null;
  }
}

/**
 * The profile `name` from backend/.dev-kep/, or a new one. The identity is the preset of the profile (demo, other)
 * or the default one, with `identity` over it. A new key is made when there is none, it has expired, `recreate`
 * is set or the identity asked for differs from the stored one (the certificate states the identity).
 */
export async function loadOrCreateProfile(
  name: string,
  identity: Partial<DevIdentity> = {},
  recreate = false,
): Promise<DevProfile> {
  assertProfileName(name);
  const stored = readStored(name);
  const base = DEV_PROFILE_PRESETS[name] ?? stored?.identity ?? DEFAULT_DEV_IDENTITY;
  const wanted: DevIdentity = { ...base, ...identity };
  const usable =
    stored &&
    !recreate &&
    new Date(stored.notAfter).getTime() > Date.now() + DAY_MS &&
    sameIdentity(stored.identity, wanted);
  if (!usable) return createProfile(name, wanted);

  const privateKey = await crypto().importKey(
    'pkcs8',
    new Uint8Array(Buffer.from(stored.privateKey, 'base64')),
    ALGORITHM,
    false,
    ['sign'],
  );
  return {
    name,
    identity: stored.identity,
    privateKey,
    certificate: Buffer.from(stored.certificate, 'base64'),
    created: false,
  };
}

/** A detached CAdES-BES signature (.p7s, DER) of exactly `document`: signed attributes, the certificate inside. */
export async function signDetached(document: Uint8Array<ArrayBuffer>, profile: DevProfile): Promise<Buffer> {
  const cert = pkijs.Certificate.fromBER(new Uint8Array(profile.certificate));
  const digest = createHash('sha256').update(document).digest();
  const sd = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: DEV_KEP_OID.data }),
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: cert.issuer, serialNumber: cert.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            new pkijs.Attribute({
              type: DEV_KEP_OID.contentType,
              values: [new asn1js.ObjectIdentifier({ value: DEV_KEP_OID.data })],
            }),
            new pkijs.Attribute({
              type: DEV_KEP_OID.signingTime,
              values: [new asn1js.UTCTime({ valueDate: new Date() })],
            }),
            new pkijs.Attribute({
              type: DEV_KEP_OID.messageDigest,
              values: [new asn1js.OctetString({ valueHex: new Uint8Array(digest) })],
            }),
          ],
        }),
      }),
    ],
    certificates: [cert],
  });
  // a copy: a small Buffer is a view into a shared pool, its `.buffer` holds other bytes too
  await sd.sign(profile.privateKey, 0, 'SHA-256', document.slice().buffer);
  const ci = new pkijs.ContentInfo({ contentType: DEV_KEP_OID.signedData, content: sd.toSchema(true) });
  return Buffer.from(ci.toSchema().toBER(false));
}
