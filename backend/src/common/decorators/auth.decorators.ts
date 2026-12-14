import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthenticatedRequest, AuthUser, Scope, UserRole } from '../../shared/interfaces/auth.interface.js';
import { entityScope } from '../utils/entity-scope.utils.js';
import {
  ALLOW_ACCOUNTANT,
  ALLOW_UNASSIGNED,
  ALLOW_PENDING_PASSWORD,
  ALLOW_PENDING_TERMS,
  ALLOW_UNPAID,
  ALLOW_VENDOR,
  IDENTITY_ROUTE,
  IS_PUBLIC,
  ROLES,
} from '../constants/auth.constants.js';

/** Route without authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Roles allowed on the route. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** Route available even before the user has changed a temporary password. */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);

/** The signed-in user of the request. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().user;
});

/** Route open to the vendor account (it sees nothing else — no personal data). */
export const AllowVendor = () => SetMetadata(ALLOW_VENDOR, true);

/**
 * Route open to the accountant of a legal entity (deny by default): the payments of his legal entity, its general
 * requisites, his own profile. Everything else answers 403 PAYMENTS_ONLY — he never reaches personal data.
 */
export const AllowAccountant = () => SetMetadata(ALLOW_ACCOUNTANT, true);

/** Route available before the agreement is accepted (own profile, the agreement itself). */
export const AllowPendingTerms = () => SetMetadata(ALLOW_PENDING_TERMS, true);

/** Route available while no plan is chosen / the subscription has expired (the payment page). */
export const AllowUnpaid = () => SetMetadata(ALLOW_UNPAID, true);

/** Route open to an account without a legal entity (own profile, adding the legal entity by the director). */
export const AllowUnassigned = () => SetMetadata(ALLOW_UNASSIGNED, true);

/**
 * The legal entity whose data the request may touch: null — all (the main administrator),
 * otherwise the user's own. Every query of personal data is filtered by it.
 */
export const EntityScope = createParamDecorator((_: unknown, ctx: ExecutionContext): Scope => {
  return entityScope(ctx.switchToHttp().getRequest<AuthenticatedRequest>().user);
});

/**
 * The identity routes (/api/auth/*) serve every application of the domain, so an account without
 * «Військовий облік» (e.g. only «Кадровий облік») still signs in and changes its password here.
 */
export const IdentityRoute = () => SetMetadata(IDENTITY_ROUTE, true);
