import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { type CanActivateChildFn, type CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { AccountService } from '../services/account.service';
import {
  ACCOUNTANT_HOME,
  ACCOUNTANT_PROFILE,
  ENTITY_MANAGER_ROLES,
  MODULE_DENIED_URL,
} from '../constants/auth.constants';
import { hasOblik } from '../utils/modules.utils';

/** Authenticated users only; otherwise — to sign-in with a return URL. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/**
 * «Військовий облік» is one application of the domain: an account without it (only «Облік працівників») goes
 * to the portal, which lists what it has.
 */
export const moduleGuard: CanActivateFn = async () => {
  // everything injected before the first await: after it there is no injection context
  const auth = inject(AuthService);
  const router = inject(Router);
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const user = await auth.ensureLoaded();
  if (!user || hasOblik(user)) return true;
  if (browser) {
    window.location.assign(MODULE_DENIED_URL);
    return false;
  }
  // the server cannot leave the application's base path: a page that says so and sends the browser on
  return router.createUrlTree(['/no-module']);
};

export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user?.role === 'ADMIN' ? true : router.createUrlTree(['/']);
};

/** The legal entity card and the accounts: the main administrator, the entity administrator, the director. */
export const managerGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user && ENTITY_MANAGER_ROLES.includes(user.role)
    ? true
    : router.createUrlTree(['/settings']);
};

/** A new legal entity: the main administrator, or the director while his account has none. */
export const entityCreatorGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ensureLoaded();
  return auth.canAddEntity() ? true : router.createUrlTree(['/settings']);
};

/** Pages that change data (new card, editing, import) — every staff role. */
export const editorGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ensureLoaded();
  return auth.canEdit() ? true : router.createUrlTree(['/employees']);
};

/**
 * Without a legal entity there is nothing to work with: the director is sent to add his,
 * the others see that the main administrator has to assign them.
 */
export const entityAssignedGuard: CanActivateChildFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ensureLoaded();
  if (!auth.needsEntity()) return true;
  const open = ['/profile', '/settings/legal-entities/new', '/no-entity'];
  if (open.some((p) => state.url.startsWith(p))) return true;
  return router.createUrlTree([auth.isDirector() ? '/settings/legal-entities/new' : '/no-entity']);
};

/** Sign-in page — only for users who are not signed in. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user ? router.createUrlTree(['/']) : true;
};

/**
 * Until the temporary password is changed only the profile (password change) is available — the accountant's profile
 * is in the account area (he never opens the menu of the registration).
 */
export const passwordChangeGuard: CanActivateChildFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  const profile = user?.role === 'ACCOUNTANT' ? ACCOUNTANT_PROFILE : '/profile';
  if (!user?.mustChangePassword || state.url.startsWith(profile)) return true;
  return router.createUrlTree([profile]);
};

/** The staff area (personal data) — not for the vendor account: it is sent to its payment page. */
export const staffGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user?.role === 'VENDOR' ? router.createUrlTree(['/vendor']) : true;
};

/**
 * The registration (the menu, the employees, the lists, the letters, the print pages) — not for the accountant: he
 * works with the payments and the requisites in the account area. The server refuses him the rest anyway
 * (PAYMENTS_ONLY); this keeps him off the pages that would only fail.
 */
export const accountantGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user?.role === 'ACCOUNTANT' ? router.createUrlTree([ACCOUNTANT_HOME]) : true;
};

/** The payment page — only for the vendor account. */
export const vendorGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  return user.role === 'VENDOR' ? true : router.createUrlTree(['/']);
};

/** After the password — the agreement: until it is accepted only its page is open. */
export const termsGuard: CanActivateChildFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ensureLoaded();
  if (!auth.needsTerms() || state.url.startsWith('/account/terms')) return true;
  return router.createUrlTree(['/account/terms']);
};

/** Pages that stay open while the plan is not chosen / the access is suspended. */
const OPEN_WITHOUT_PLAN = [
  '/profile',
  '/accessibility',
  '/settings/legal-entities/new',
  '/no-entity',
];

/**
 * A legal entity that signed up itself works by subscription: no plan — to the plans (the head) or to the
 * subscription page (the others); the free period / the paid term is over — to the subscription page.
 */
export const subscriptionGuard: CanActivateChildFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const account = inject(AccountService);
  const user = await auth.ensureLoaded();
  if (!user?.legalEntityId || user.role === 'ADMIN' || user.role === 'VENDOR') return true;
  if (OPEN_WITHOUT_PLAN.some((p) => state.url.startsWith(p))) return true;
  const view = await account.subscriptionState().catch(() => null);
  if (!view?.required) return true;
  if (view.state === 'NONE') {
    return router.createUrlTree([view.canManage ? '/account/plans' : '/account/subscription']);
  }
  return view.state === 'EXPIRED' ? router.createUrlTree(['/account/subscription']) : true;
};
