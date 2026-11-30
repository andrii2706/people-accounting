import { createPublicKey, verify as verifySignature, type JsonWebKey as NodeJwk, type KeyObject } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { SESSION_ALGORITHM } from '../platform/contracts/session.js';
import type { SsoFailure } from '../shared/interfaces/auth.interface.js';
import { pinnedTicketKeys } from './utils/sso.utils.js';

/** Locally only: the keys of the portal are fetched again after this time (a new key of the portal is picked up). */
const JWKS_CACHE_MS = 10 * 60_000;

/** A refused token of the portal: the reason (for the sign-in page ?sso=…) and the details for the log. */
export class TicketError extends Error {
  constructor(
    readonly reason: SsoFailure,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The key of the portal this module trusts — for the SSO tickets and for the requests of the portal itself
 * (the service tokens): pinned in the settings (PORTAL_TICKET_JWKS, always in production) or, locally without
 * it, fetched from PORTAL_JWKS_URL. Neither — nothing from the portal is accepted.
 */
@Injectable()
export class PortalKeysService {
  private remote: { at: number; byKid: Map<string, KeyObject> } | null = null;
  private pinned: { raw: string; byKid: Map<string, KeyObject> | null } | null = null;

  /** The signature of a JWT of the portal (ES256, its ticket key) — the claims; the claims are checked by the caller. */
  async verify(token: string | undefined): Promise<Record<string, unknown>> {
    const parts = (token ?? '').split('.');
    const keys = this.keySource();
    if (parts.length !== 3) throw new Error('не JWT');
    const [head, body, sig] = parts as [string, string, string];
    const header = JSON.parse(Buffer.from(head, 'base64url').toString()) as { alg?: string; kid?: string };
    if (header.alg !== SESSION_ALGORITHM) throw new Error(`алгоритм ${header.alg}`);
    const key = await this.keyOf(keys, header.kid ?? '');
    const valid = verifySignature(
      'sha256',
      Buffer.from(`${head}.${body}`),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(sig, 'base64url'),
    );
    if (!valid) throw new Error('підпис');
    return JSON.parse(Buffer.from(body, 'base64url').toString()) as Record<string, unknown>;
  }

  /**
   * Where the key of a ticket comes from: pinned in the settings (always in production) or, locally without it,
   * fetched from the portal. Neither — the entrance is off.
   */
  private keySource(): Map<string, KeyObject> | string {
    const raw = process.env.PORTAL_TICKET_JWKS ?? '';
    if (this.pinned?.raw !== raw) {
      let byKid: Map<string, KeyObject> | null = null;
      try {
        byKid = pinnedTicketKeys(raw);
      } catch (err) {
        throw new TicketError('off', `PORTAL_TICKET_JWKS: ${(err as Error).message}`);
      }
      this.pinned = { raw, byKid };
    }
    if (this.pinned.byKid) return this.pinned.byKid;
    const url = process.env.NODE_ENV === 'production' ? '' : (process.env.PORTAL_JWKS_URL ?? '');
    if (!url) throw new TicketError('off', 'PORTAL_TICKET_JWKS не задано — вхід з порталу вимкнено');
    return url;
  }

  private async keyOf(source: Map<string, KeyObject> | string, kid: string): Promise<KeyObject> {
    if (typeof source !== 'string') {
      const key = source.get(kid);
      if (!key) throw new TicketError('keys', `ключ квитка ${kid} не закріплено в PORTAL_TICKET_JWKS`);
      return key;
    }
    const fresh = this.remote && Date.now() - this.remote.at < JWKS_CACHE_MS;
    if (!fresh || !this.remote!.byKid.has(kid)) {
      try {
        const res = await fetch(source, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`JWKS порталу: HTTP ${res.status}`);
        const { keys } = (await res.json()) as { keys: (NodeJwk & { kid?: string })[] };
        this.remote = {
          at: Date.now(),
          byKid: new Map(keys.map((k) => [k.kid ?? '', createPublicKey({ key: k, format: 'jwk' })])),
        };
      } catch (err) {
        const cause = ((err as Error).cause as { code?: string } | undefined)?.code;
        throw new TicketError(
          'keys',
          `ключі порталу (${source}): ${(err as Error).message}${cause ? ` — ${cause}` : ''}`,
        );
      }
    }
    const key = this.remote!.byKid.get(kid);
    if (!key) throw new TicketError('keys', `ключі порталу (${source}): невідомий ключ`);
    return key;
  }
}
