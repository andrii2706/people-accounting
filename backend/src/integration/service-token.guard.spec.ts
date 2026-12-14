import { generateKeyPairSync, sign } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalKeysService } from '../auth/portal-keys.service.js';
import { SERVICE_SCOPES, SESSION_ISSUER, SSO_TICKET_TYPE } from '../platform/contracts/session.js';
import { ServiceTokenGuard } from './service-token.guard.js';

// throwaway key pairs: the «portal» and a stranger — only for this test
const portal = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PINNED = JSON.stringify({ keys: [{ ...portal.publicKey.export({ format: 'jwk' }), kid: 'k1' }] });

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims: Record<string, unknown> = {}, key = portal.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: 'k1' });
  const body = b64({
    iss: SESSION_ISSUER,
    sub: 'portal',
    aud: 'oblik',
    typ: 'svc',
    scope: SERVICE_SCOPES.offers,
    iat: now,
    exp: now + 60,
    jti: 'j1',
    ...claims,
  });
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}

function context(authorization: string | undefined, scope: string | null = SERVICE_SCOPES.offers) {
  const handler = () => undefined;
  if (scope) Reflect.defineMetadata('serviceScope', scope, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }),
  } as never;
}

let guard: ServiceTokenGuard;
beforeEach(() => {
  process.env['PORTAL_TICKET_JWKS'] = PINNED;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('a pinned key is never fetched');
    }),
  );
  guard = new ServiceTokenGuard(new Reflector(), new PortalKeysService());
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env['PORTAL_TICKET_JWKS'];
});

describe('ServiceTokenGuard', () => {
  it('a token of the portal for this module and scope', async () => {
    await expect(guard.canActivate(context(`Bearer ${token()}`))).resolves.toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['not Bearer', `Basic ${token()}`],
    ['signed by a stranger', `Bearer ${token({}, stranger.privateKey)}`],
    ['another module', `Bearer ${token({ aud: 'kadry' })}`],
    ['another scope', `Bearer ${token({ scope: 'employees:read' })}`],
    ['an SSO ticket of a person', `Bearer ${token({ typ: SSO_TICKET_TYPE })}`],
    ['expired', `Bearer ${token({ iat: 1, exp: 61 })}`],
    ['lives longer than a minute', `Bearer ${token({ exp: Math.floor(Date.now() / 1000) + 3600 })}`],
    ['garbage', 'Bearer abc.def'],
  ])('refused: %s', async (_why, header) => {
    await expect(guard.canActivate(context(header))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('a route without a scope is never opened', async () => {
    await expect(guard.canActivate(context(`Bearer ${token()}`, null))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('no pinned key in production — refused', async () => {
    delete process.env['PORTAL_TICKET_JWKS'];
    vi.stubEnv('NODE_ENV', 'production');
    await expect(guard.canActivate(context(`Bearer ${token()}`))).rejects.toBeInstanceOf(UnauthorizedException);
    vi.unstubAllEnvs();
  });
});
