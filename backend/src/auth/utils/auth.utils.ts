import { addressOf } from '../../documents/name-declension.js';
import { loadEnv } from '../../config/env.js';
import { APP_IDS } from '../../platform/contracts/apps.js';
import { passwordExpiresAt } from '../../common/utils/password-policy.utils.js';
import type { AuthUser, PasswordAgeFields, SessionPayload } from '../../shared/interfaces/auth.interface.js';
/**
 * Only the public fields of a user (the entity also holds hashes and counters) + when the password expires.
 * `offerAccepted` — has the legal entity accepted the offer (OfferGateService); true when not required.
 */
export const toAuthUser = (u: AuthUser & Partial<PasswordAgeFields>, offerAccepted = true): AuthUser => {
  const env = loadEnv();
  const expires = passwordExpiresAt(
    { role: u.role, passwordChangedAt: u.passwordChangedAt ?? null },
    env.passwordMaxAgeDays,
    env.passwordExpiryRoles,
  );
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    legalEntityId: u.legalEntityId ?? null,
    mustChangePassword: u.mustChangePassword,
    passwordExpiresAt: expires ? expires.toISOString() : null,
    signupSource: u.signupSource ?? 'ADMIN',
    termsAccepted: offerAccepted,
    modules: modulesOf(u),
  };
};

/** The applications of the account; the main administrator — all of them. */
export function modulesOf(u: { role: string; modules?: string[] }): string[] {
  if (u.role === 'ADMIN') return [...APP_IDS];
  return (u.modules ?? ['oblik']).filter((m) => (APP_IDS as readonly string[]).includes(m));
}

/** The user for the frontend's session + how to address him («п. Галино») — for the greeting on the screen. */
export async function withAddress(user: AuthUser): Promise<AuthUser> {
  return { ...user, address: await addressOf(user.fullName) };
}

/**
 * The user of a session as the screens and the services see it. A support access of the main administrator
 * (`sup` from the portal) — the administrator of that one company only (its data, nothing of the other ones),
 * read-only, until `sup.until`. null — the session claims a support access it cannot have (not the main
 * administrator, no company, expired): such a session is refused.
 */
export function sessionUser(user: AuthUser, payload: SessionPayload, now = Math.floor(Date.now() / 1000)) {
  const sup = payload.sup;
  if (!sup) return user;
  if (user.role !== 'ADMIN' || !payload.ent || typeof sup.until !== 'number' || sup.until <= now) return null;
  return {
    ...user,
    role: 'ENTITY_ADMIN',
    legalEntityId: payload.ent,
    modules: ['oblik'],
    support: { legalEntityId: payload.ent, reason: sup.reason, until: sup.until },
  } satisfies AuthUser;
}
