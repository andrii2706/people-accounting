import { createPublicKey, type JsonWebKey as NodeJwk, type KeyObject } from 'node:crypto';

/** A public key of the portal in the settings: EC P-256 with its id, without the private part. */
type TicketJwk = NodeJwk & { kid: string };

/**
 * The public keys of the SSO tickets of the portal pinned in the settings (PORTAL_TICKET_JWKS, `{"keys":[…]}`):
 * kid → key. null — not set; throws on anything but public EC P-256 keys with a kid (a private key is refused:
 * it does not belong in the settings of a module).
 */
export function pinnedTicketKeys(raw: string | undefined): Map<string, KeyObject> | null {
  const text = (raw ?? '').trim().replace(/^'(.*)'$/s, '$1');
  if (!text) return null;
  const { keys } = JSON.parse(text) as { keys?: TicketJwk[] };
  const list = Array.isArray(keys) ? keys : [];
  const ok =
    list.length > 0 &&
    list.every((k) => k.kty === 'EC' && k.crv === 'P-256' && !!k.x && !!k.y && !('d' in k) && !!k.kid);
  if (!ok) throw new Error('потрібні відкриті ключі EC P-256 з kid');
  return new Map(list.map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]));
}

/** A page of this application for `next` — never another site (//host, \\host). */
export function safeNext(next: unknown, fallback: string): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\')
    ? next
    : fallback;
}
