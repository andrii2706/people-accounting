import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { Response } from 'express';
import type { Repository } from 'typeorm';
import { SessionService } from '../../auth/session.service.js';
import { modulesOf, sessionUser, toAuthUser } from '../../auth/utils/auth.utils.js';
import { MODULE_NOT_CONNECTED } from '../../platform/contracts/session.js';
import { BILLING_BLOCKED_MESSAGE, BILLING_DEBT_CODE } from '../../billing/billing.constants.js';
import { BillingService } from '../../billing/billing.service.js';
import { blockedMessage } from '../../billing/utils/billing.utils.js';
import { OfferGateService } from '../../subscriptions/offer-gate.service.js';
import { SubscriptionGateService } from '../../subscriptions/subscription-gate.service.js';
import {
  PLAN_REQUIRED,
  SUBSCRIPTION_EXPIRED,
  SUBSCRIPTION_MANAGERS,
  TERMS_REQUIRED,
} from '../../subscriptions/subscriptions.constants.js';
import { loadEnv } from '../../config/env.js';
import { passwordExpiresAt } from '../utils/password-policy.utils.js';
import { User } from '../../users/user.entity.js';
import type { MaybeAuthenticatedRequest, UserRole } from '../../shared/interfaces/auth.interface.js';
import {
  ALLOW_ACCOUNTANT,
  IDENTITY_ROUTE,
  ALLOW_PENDING_PASSWORD,
  ALLOW_PENDING_TERMS,
  ALLOW_UNASSIGNED,
  ALLOW_UNPAID,
  ALLOW_VENDOR,
  IS_PUBLIC,
  NO_LEGAL_ENTITY,
  PASSWORD_CHANGE_REQUIRED,
  PAYMENTS_ONLY,
  PAYMENTS_ONLY_MESSAGE,
  READ_METHODS,
  ROLES,
  SUPPORT_READ_ONLY,
} from '../constants/auth.constants.js';

/**
 * Global guard. The session is an httpOnly cookie only (Bearer tokens are deliberately not accepted).
 * Checks the user in the DB on every request: locked / password changed ⇒ the session is invalid immediately.
 */
/** This application among the applications of the domain (platform/contracts/apps). */
const THIS_APP = 'oblik';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly subscriptions: SubscriptionGateService,
    private readonly offers: OfferGateService,
    private readonly billing: BillingService,
  ) {}

  private readonly env = loadEnv();

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const allows = (key: string) => !!this.reflector.getAllAndOverride<boolean>(key, targets);
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const http = ctx.switchToHttp();
    const req = http.getRequest<MaybeAuthenticatedRequest>();
    const res = http.getResponse<Response>();
    const token = (req.cookies as Record<string, string> | undefined)?.[this.sessions.cookieName];
    if (!token) throw new UnauthorizedException('Потрібна авторизація');

    const payload = await this.sessions.verify(token).catch(() => null);
    if (!payload || this.sessions.isExpiredAbsolutely(payload)) {
      this.sessions.clear(res);
      throw new UnauthorizedException('Сесія завершилась, увійдіть знову');
    }

    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.tokenVersion')
      .where('u.id = :id', { id: payload.sub })
      .getOne();
    if (!user || !user.isActive || user.tokenVersion !== payload.ver) {
      this.sessions.clear(res);
      throw new UnauthorizedException('Сесія недійсна, увійдіть знову');
    }

    // a password older than half a year (HR / DIRECTOR) — from now on only the password change
    const expires = passwordExpiresAt(user, this.env.passwordMaxAgeDays, this.env.passwordExpiryRoles);
    if (expires && expires < new Date() && !user.mustChangePassword) {
      await this.users.update(user.id, { mustChangePassword: true });
      user.mustChangePassword = true;
    }
    const current = sessionUser(toAuthUser(user, await this.offers.accepted(user)), payload);
    if (!current) {
      this.sessions.clear(res);
      throw new UnauthorizedException('Сервісний доступ завершився, увійдіть знову');
    }
    req.user = current;
    // a support access of the main administrator: one company, read-only (the reason is in its journal)
    if (current.support && !READ_METHODS.includes(req.method)) throw new ForbiddenException(SUPPORT_READ_ONLY);

    // «Військовий облік» is one application of the domain: an account without it (only «Кадровий облік») is let
    // in only to the sign-in service (/api/auth/*)
    if (!modulesOf(user).includes(THIS_APP) && !allows(IDENTITY_ROUTE)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: MODULE_NOT_CONNECTED,
        message: 'Військовий облік не підключено для вашого облікового запису',
      });
    }

    if (user.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, targets)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: PASSWORD_CHANGE_REQUIRED,
        message: 'Спершу змініть тимчасовий пароль',
      });
    }

    // after the password — the offer: the head of the legal entity signs it with KEP; until then its users
    // (not the main administrator, not the vendor) see only the offer page
    if (!req.user.termsAccepted && !allows(ALLOW_PENDING_TERMS)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: TERMS_REQUIRED,
        message: 'Спершу керівник юрособи має підписати оферту КЕП',
      });
    }

    // the vendor account manages the payment status only and never reaches personal data
    if (user.role === 'VENDOR' && !this.reflector.getAllAndOverride<boolean>(ALLOW_VENDOR, targets)) {
      throw new ForbiddenException('Обліковий запис постачальника має доступ лише до сторінки оплати');
    }

    // the accountant of a legal entity: its payments, its general requisites and his own profile — an allow-list
    // of routes (@AllowAccountant), never the employees, lists, letters, reports or anything else about people
    if (user.role === 'ACCOUNTANT' && !allows(ALLOW_ACCOUNTANT)) {
      throw new ForbiddenException({ statusCode: 403, code: PAYMENTS_ONLY, message: PAYMENTS_ONLY_MESSAGE });
    }

    // everyone except the main administrator (and the vendor, who sees no legal entity data) works inside
    // one legal entity; without it — only the profile and (the director) adding his legal entity
    if (
      user.role !== 'ADMIN' &&
      user.role !== 'VENDOR' &&
      !user.legalEntityId &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_UNASSIGNED, targets)
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: NO_LEGAL_ENTITY,
        message:
          user.role === 'DIRECTOR'
            ? 'Спершу додайте свою юридичну особу'
            : 'Обліковий запис ще не прив’язано до юридичної особи — зверніться до головного адміністратора',
      });
    }

    // a legal entity that signed up itself works by subscription: a plan chosen, paid or in the free period
    if (user.legalEntityId && user.role !== 'ADMIN' && user.role !== 'VENDOR' && !allows(ALLOW_UNPAID)) {
      const gate = await this.subscriptions.gate(user.legalEntityId);
      if (gate === 'PLAN_REQUIRED') {
        throw new ForbiddenException({
          statusCode: 403,
          code: PLAN_REQUIRED,
          message: SUBSCRIPTION_MANAGERS.includes(user.role)
            ? 'Оберіть тариф, щоб почати роботу'
            : 'Керівник ще не обрав тариф — зверніться до нього',
        });
      }
      if (gate === 'EXPIRED') {
        throw new ForbiddenException({
          statusCode: 403,
          code: SUBSCRIPTION_EXPIRED,
          message: 'Пробний період або оплачений строк закінчився — доступ відновиться після оплати рахунку',
        });
      }
    }

    // a debt for using the system closes the module (not the sign-in): one session after the debt was set
    // still works, the later ones are answered BILLING_DEBT — the portal shows why and what to do
    if (user.role !== 'VENDOR' && !allows(ALLOW_UNPAID) && !allows(IDENTITY_ROUTE)) {
      const { gate, contact } = await this.billing.sessionGate(user, payload.sst);
      if (gate === 'blocked') {
        throw new ForbiddenException({
          statusCode: 403,
          code: BILLING_DEBT_CODE,
          message: blockedMessage(BILLING_BLOCKED_MESSAGE, contact),
        });
      }
    }

    // the role the session works with (a support access — the administrator of one company, not the main one)
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, targets);
    if (roles?.length && !roles.includes(current.role)) throw new ForbiddenException('Недостатньо прав');

    // sliding idle timeout (a support access — never past its end)
    if (this.sessions.shouldRefresh(payload)) {
      const subject = current.support ? { ...user, legalEntityId: current.support.legalEntityId } : user;
      await this.sessions.issue(res, subject, payload.sst, payload.via, payload.sup ?? null, payload.lim ?? null);
    }
    return true;
  }
}
