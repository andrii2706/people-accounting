import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../test/fake-db.js';
import { AuditService } from '../audit/audit.service.js';
import { AuditLog } from '../employees/entities/audit-log.entity.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import { SESSION_ISSUER, SSO_TICKET_TYPE } from '../platform/contracts/session.js';
import type { SecurityService } from '../security/security.service.js';
import { User } from '../users/user.entity.js';
import { PortalKeysService } from './portal-keys.service.js';
import type { SessionService } from './session.service.js';
import { SsoController } from './sso.controller.js';

// a throwaway key pair of the «portal» — only for this test
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const JWK = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const PINNED = JSON.stringify({ keys: [JWK] });

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function ticket(claims: Record<string, unknown> = {}, header: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: 'k1', ...header });
  const body = b64({
    iss: SESSION_ISSUER,
    aud: 'oblik',
    typ: SSO_TICKET_TYPE,
    exp: now + 60,
    jti: `j${Math.random()}`,
    sub: 'portal-user-1',
    email: 'hr@example.com',
    name: 'Тестова Ольга',
    role: 'HR',
    next: '/oblik/employees',
    ...claims,
  });
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString(
    'base64url',
  );
  return `${head}.${body}.${sig}`;
}

let db: FakeDb;
let issue: ReturnType<typeof vi.fn>;
let record: ReturnType<typeof vi.fn>;
let c: SsoController;
const res = () => ({ redirect: vi.fn() });
const req = { ip: '10.0.0.1', headers: {}, socket: {} } as never;
const users = () => db.getRepository<User>(User);
const target = (r: { redirect: ReturnType<typeof vi.fn> }) => r.redirect.mock.calls[0]?.[1] as string;

beforeEach(() => {
  db = new FakeDb();
  db.getRepository(LegalEntity).seed({ id: 'le1', fullName: 'ТОВ «Вигадана»', edrpou: '12345678' } as never);
  users().seed({ id: 'u-hr', email: 'hr@example.com', role: 'HR', legalEntityId: 'le1', isActive: true } as never);
  // used_sso_tickets: INSERT … ON CONFLICT DO NOTHING RETURNING — a row only for a new jti
  const used = new Set<string>();
  db.onQuery = (sql, params) => {
    if (!sql.startsWith('INSERT')) return [];
    const jti = String(params?.[0]);
    if (used.has(jti)) return [];
    used.add(jti);
    return [{ jti }];
  };
  issue = vi.fn();
  record = vi.fn();
  process.env['PORTAL_TICKET_JWKS'] = PINNED;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('a pinned key is never fetched');
    }),
  );
  c = new SsoController(
    { issue } as unknown as SessionService,
    db.dataSource as never,
    new AuditService(db.getRepository(AuditLog) as never),
    { record } as unknown as SecurityService,
    new PortalKeysService(),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env['PORTAL_TICKET_JWKS'];
  delete process.env['PORTAL_JWKS_URL'];
});

describe('SsoController — вхід з порталу', () => {
  it('дійсний квиток: обліковий запис цього модуля з тим email прив’язується до людини порталу, сесія, перехід', async () => {
    const r = res();
    await c.sso(ticket({ role: 'ENTITY_ADMIN', company: { code: '99999999' } }), req, r as never);
    // the role and the legal entity are those of this module — the ticket widens nothing
    expect(users().rows[0]).toMatchObject({
      id: 'u-hr',
      role: 'HR',
      legalEntityId: 'le1',
      portalUserId: 'portal-user-1',
    });
    expect(issue).toHaveBeenCalledWith(
      r,
      expect.objectContaining({ id: 'u-hr', role: 'HR' }),
      undefined,
      'portal',
      null,
      null,
    );
    expect(target(r)).toBe('/oblik/employees');
    expect(db.getRepository<AuditLog>(AuditLog).rows[0].action).toBe('LOGIN');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('нового облікового запису з квитка не створює; прив’язаний до іншої людини — не віддає', async () => {
    const r = res();
    await c.sso(ticket({ email: 'new@example.com' }), req, r as never);
    expect(target(r)).toBe('/oblik/login?reason=sso&sso=account');
    expect(users().rows).toHaveLength(1);

    // the email is the same, but the account is bound to another person of the portal (a hacked portal
    // made a new person with this email) — no entrance
    users().rows[0].portalUserId = 'portal-user-1';
    const other = res();
    await c.sso(ticket({ sub: 'portal-user-2' }), req, other as never);
    expect(target(other)).toBe('/oblik/login?reason=sso&sso=account');
    // the bound person comes in even with another email in the portal
    const bound = res();
    await c.sso(ticket({ email: 'renamed@example.com' }), req, bound as never);
    expect(target(bound)).toBe('/oblik/employees');
    expect(issue).toHaveBeenCalledTimes(1);
  });

  it('тимчасовий доступ постачальника: кінець із квитка йде в сесію', async () => {
    const until = Math.floor(Date.now() / 1000) + 3600;
    await c.sso(ticket({ accessUntil: until }), req, res() as never);
    expect(issue).toHaveBeenCalledWith(expect.anything(), expect.anything(), undefined, 'portal', null, until);
    // a time already over — no limit taken from it (the portal never sends one)
    issue.mockClear();
    await c.sso(ticket({ accessUntil: 5 }), req, res() as never);
    expect(issue.mock.calls[0]?.[5]).toBeNull();
  });

  it('квиток використовується один раз', async () => {
    const t = ticket();
    await c.sso(t, req, res() as never);
    const again = res();
    await c.sso(t, req, again as never);
    expect(target(again)).toBe('/oblik/login?reason=sso&sso=used');
  });

  it('відмова: прострочений, чужий модуль, підробка, інший алгоритм, без email / sub, вимкнений запис', async () => {
    const bad = [
      ticket({ exp: 1 }),
      ticket({ aud: 'kadry' }),
      ticket({}, { alg: 'HS256' }),
      ticket({ email: '' }),
      ticket({ sub: '' }),
      `${ticket().slice(0, -4)}AAAA`,
      'not-a-jwt',
    ];
    const pages: string[] = [];
    for (const t of bad) {
      const r = res();
      await c.sso(t, req, r as never);
      pages.push(target(r));
    }
    // a refused ticket — the sign-in of THIS module (not the portal: that looked like a reload) with the reason
    expect(pages).toEqual([
      '/oblik/login?reason=sso&sso=expired',
      '/oblik/login?reason=sso&sso=invalid',
      '/oblik/login?reason=sso&sso=invalid',
      '/oblik/login?reason=sso&sso=invalid',
      '/oblik/login?reason=sso&sso=invalid',
      '/oblik/login?reason=sso&sso=invalid',
      '/login?reason=sso&sso=invalid',
    ]);
    users().rows[0].isActive = false;
    const r = res();
    await c.sso(ticket(), req, r as never);
    expect(target(r)).toBe('/oblik/login?reason=sso&sso=account');
    expect(issue).not.toHaveBeenCalled();
  });

  it('ключ закріплено: квиток, підписаний іншим ключем з тим самим kid, не приймається', async () => {
    const rogue = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    const t = ticket();
    const [head, body] = t.split('.');
    const forged = `${head}.${body}.${sign('sha256', Buffer.from(`${head}.${body}`), { key: rogue, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    const r = res();
    await c.sso(forged, req, r as never);
    expect(target(r)).toBe('/oblik/login?reason=sso&sso=invalid');
    const unknown = res();
    await c.sso(ticket({}, { kid: 'k2' }), req, unknown as never);
    expect(target(unknown)).toBe('/oblik/login?reason=sso&sso=keys');
    // a private key in the settings is refused
    process.env['PORTAL_TICKET_JWKS'] = JSON.stringify({ keys: [{ ...JWK, d: 'secret' }] });
    const priv = res();
    await c.sso(ticket(), req, priv as never);
    expect(target(priv)).toBe('/oblik/login?reason=sso&sso=off');
  });

  it('головний адміністратор: лише сервісний доступ з підставою — одна компанія, журнал безпеки', async () => {
    users().seed({
      id: 'u-admin',
      email: 'admin@example.com',
      role: 'ADMIN',
      legalEntityId: null,
      isActive: true,
    } as never);
    const plain = res();
    await c.sso(ticket({ email: 'admin@example.com', sub: 'portal-admin', role: 'ADMIN' }), req, plain as never);
    expect(target(plain)).toBe('/oblik/login?reason=sso&sso=support');
    expect(issue).not.toHaveBeenCalled();

    const until = Math.floor(Date.now() / 1000) + 3600;
    const reason = 'Звернення №42: не формується звіт';
    const r = res();
    await c.sso(
      ticket({
        email: 'admin@example.com',
        sub: 'portal-admin',
        company: { code: '12345678' },
        support: { reason, until },
      }),
      req,
      r as never,
    );
    expect(target(r)).toBe('/oblik/employees');
    expect(issue).toHaveBeenCalledWith(
      r,
      expect.objectContaining({ id: 'u-admin', legalEntityId: 'le1' }),
      undefined,
      'portal',
      { reason, until },
    );
    expect(record).toHaveBeenCalledWith(
      'SUPPORT_ACCESS',
      expect.objectContaining({ userId: 'u-admin', legalEntityId: 'le1' }),
      expect.objectContaining({ note: reason }),
    );

    // a company unknown here — no support access
    const unknown = res();
    await c.sso(
      ticket({
        email: 'admin@example.com',
        sub: 'portal-admin',
        company: { code: '00000000' },
        support: { reason, until },
      }),
      req,
      unknown as never,
    );
    expect(target(unknown)).toBe('/oblik/login?reason=sso&sso=support');
  });

  it('без ключа вхід з порталу вимкнено; «next» на інший сайт — на головну модуля', async () => {
    const t = ticket({ next: '//evil.example.com/' });
    delete process.env['PORTAL_TICKET_JWKS'];
    const off = res();
    await c.sso(t, req, off as never);
    expect(target(off)).toBe('/login?reason=sso&sso=off');
    process.env['PORTAL_TICKET_JWKS'] = PINNED;
    const r = res();
    await c.sso(t, req, r as never);
    expect(target(r)).toBe('/');
  });

  it('локально без закріпленого ключа — ключі з порталу; недоступні — «keys»; у продакшні не завантажуються', async () => {
    delete process.env['PORTAL_TICKET_JWKS'];
    process.env['PORTAL_JWKS_URL'] = 'http://localhost:3100/api/auth/.well-known/jwks.json';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ keys: [JWK] }) })),
    );
    const ok = res();
    await c.sso(ticket(), req, ok as never);
    expect(target(ok)).toBe('/oblik/employees');

    c = new SsoController(
      { issue } as unknown as SessionService,
      db.dataSource as never,
      new AuditService(db.getRepository(AuditLog) as never),
      { record } as unknown as SecurityService,
      new PortalKeysService(),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      }),
    );
    const down = res();
    await c.sso(ticket(), req, down as never);
    expect(target(down)).toBe('/oblik/login?reason=sso&sso=keys');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 })),
    );
    const notFound = res();
    await c.sso(ticket(), req, notFound as never);
    expect(target(notFound)).toBe('/oblik/login?reason=sso&sso=keys');

    vi.stubEnv('NODE_ENV', 'production');
    const prod = res();
    await c.sso(ticket(), req, prod as never);
    expect(target(prod)).toBe('/oblik/login?reason=sso&sso=off');
    vi.unstubAllEnvs();
  });
});
