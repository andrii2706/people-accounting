import { Controller, Get, Logger, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { IdentityRoute, Public } from '../common/decorators/auth.decorators.js';
import { LegalEntity } from '../legal-entities/legal-entity.entity.js';
import {
  acceptAccessUntil,
  acceptSupportGrant,
  SESSION_ISSUER,
  SSO_TICKET_TYPE,
  type SsoTicketClaims,
} from '../platform/contracts/session.js';
import { SecurityService } from '../security/security.service.js';
import { actorOf, clientIp } from '../security/utils/security.utils.js';
import type { SsoFailure } from '../shared/interfaces/auth.interface.js';
import { User } from '../users/user.entity.js';
import { PortalKeysService, TicketError } from './portal-keys.service.js';
import { SessionService } from './session.service.js';
import { safeNext } from './utils/sso.utils.js';

/** This module in the tickets of the portal (`aud`). */
const THIS_MODULE = 'oblik';

/**
 * `next` of a ticket WITHOUT checking it — only to choose between two pages of this module (/oblik/login or /login)
 * when the ticket is refused; nothing else is taken from an unchecked ticket.
 */
function unverifiedNext(ticket: string | undefined): string {
  try {
    const body = JSON.parse(Buffer.from((ticket ?? '').split('.')[1] ?? '', 'base64url').toString()) as {
      next?: unknown;
    };
    return typeof body.next === 'string' ? body.next : '';
  } catch {
    return '';
  }
}

/**
 * The entrance from the portal (SSO). The portal signs the person in and, on a click, sends a one-time ticket here.
 * The portal is trusted with WHO the person is, never with WHAT he may do here:
 *  - the ticket is checked with the key of the portal pinned in the settings of this module (PORTAL_TICKET_JWKS) —
 *    a hacked portal cannot hand over a key of its own; locally without it — fetched from PORTAL_JWKS_URL;
 *  - a ticket opens the module once (used_sso_tickets — also across the instances of the module);
 *  - the account is the one of THIS module bound to the person of the portal (users.portalUserId). The first
 *    entrance binds the account with the same email that is not bound yet; no account — no entrance (an
 *    administrator of this module adds it), the role and the legal entity are those of this module, never of the
 *    ticket;
 *  - the main administrator comes in only with a support access the portal gave him with a reason: the data of one
 *    company, read-only, for an hour at most; the company sees it in its security journal and gets a letter.
 * Its own sign-in (/login) works as before. Without a key the entrance is off.
 */
@ApiExcludeController()
@Public()
@IdentityRoute()
@Controller('auth')
export class SsoController {
  private readonly log = new Logger('SSO');

  constructor(
    private readonly sessions: SessionService,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly security: SecurityService,
    private readonly keys: PortalKeysService,
  ) {}

  @Get('sso')
  async sso(@Query('ticket') ticket: string | undefined, @Req() req: Request, @Res() res: Response) {
    let failure: SsoFailure = 'invalid';
    const claims = await this.check(ticket).catch((err: Error) => {
      failure = err instanceof TicketError ? err.reason : 'invalid';
      this.log.warn(`Portal ticket refused: ${err.message}`);
      return null;
    });
    // the base of this application on the domain: /oblik/ behind the portal, / alone. A refused ticket still
    // goes to the sign-in of THIS module: «/login» behind the portal is the portal itself, which sees its own
    // session and shows the list of modules again — the click on «Військовий облік» looked like a reload.
    const base = (claims?.next ?? unverifiedNext(ticket)).startsWith('/oblik/') ? '/oblik/' : '/';
    const refuse = (reason: SsoFailure) => res.redirect(302, `${base}login?reason=sso&sso=${reason}`);
    if (!claims) return refuse(failure);

    const user = await this.accountOf(claims);
    if (!user?.isActive) {
      this.log.warn(`Portal sign-in refused: no active account for portal user ${claims.sub}`);
      return refuse('account');
    }
    const next = safeNext(claims.next, base);
    const ip = clientIp(req);

    if (user.role === 'ADMIN') {
      // the main administrator sees all companies — from the portal only one, read-only, with a reason
      const support = acceptSupportGrant(claims.support);
      const entity =
        support && claims.company?.code
          ? await this.dataSource.getRepository(LegalEntity).findOneBy({ edrpou: claims.company.code })
          : null;
      if (!support || !entity) {
        this.log.warn(`Portal sign-in refused: main administrator ${user.id} without a support grant`);
        return refuse('support');
      }
      await this.sessions.issue(res, { ...user, legalEntityId: entity.id }, undefined, 'portal', support);
      await this.audit.log(
        'auth',
        user.id,
        'LOGIN',
        { via: [null, 'portal'], support: [null, entity.id], ip: [null, ip] },
        user,
      );
      await this.security.record(
        'SUPPORT_ACCESS',
        { ...actorOf(req, user), legalEntityId: entity.id },
        {
          note: support.reason,
          until: new Date(support.until * 1000).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' }),
        },
      );
      return res.redirect(302, next);
    }

    // the temporary access of the vendor (a missed payment): the session ends with it
    await this.sessions.issue(res, user, undefined, 'portal', null, acceptAccessUntil(claims.accessUntil));
    await this.audit.log('auth', user.id, 'LOGIN', { via: [null, 'portal'], ip: [null, ip] }, user);
    return res.redirect(302, next);
  }

  /** The signature (ES256, the ticket key of the portal), the issuer, this module, not expired, not used. */
  private async check(ticket: string | undefined): Promise<SsoTicketClaims> {
    // the signature with the pinned key of the portal (PortalKeysService)
    const claims = (await this.keys.verify(ticket)) as unknown as SsoTicketClaims;
    const now = Math.floor(Date.now() / 1000);
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== SESSION_ISSUER || !audience.includes(THIS_MODULE) || claims.typ !== SSO_TICKET_TYPE) {
      throw new Error('не квиток для цього модуля');
    }
    if (!claims.exp || claims.exp < now) throw new TicketError('expired', 'квиток прострочено');
    if (!claims.sub || !claims.email) throw new Error('без sub / email');
    if (!claims.jti || !(await this.take(claims.jti, claims.exp))) {
      throw new TicketError('used', 'квиток уже використано');
    }
    return claims;
  }

  /** Marks the ticket used; false — it was used already (by this or another instance of the module). */
  private async take(jti: string, exp: number): Promise<boolean> {
    await this.dataSource.query(`DELETE FROM "used_sso_tickets" WHERE "expiresAt" < now()`);
    const rows = (await this.dataSource.query(
      `INSERT INTO "used_sso_tickets" ("jti", "expiresAt") VALUES ($1, to_timestamp($2))
       ON CONFLICT ("jti") DO NOTHING RETURNING "jti"`,
      [jti.slice(0, 64), exp],
    )) as unknown[];
    return rows.length > 0;
  }

  /**
   * The account of this module for the person of the portal: bound to him (portalUserId), or — the first
   * entrance — the one with his email that is not bound to anybody yet (it is bound now). Never a new one: the
   * accounts of this module are added by its administrators.
   */
  private async accountOf(claims: SsoTicketClaims): Promise<User | null> {
    const users = this.dataSource.getRepository(User);
    const query = () => users.createQueryBuilder('u').addSelect('u.tokenVersion');
    const bound = await query().where('u.portalUserId = :sub', { sub: claims.sub }).getOne();
    if (bound) return bound;
    const byEmail = await query()
      .where('LOWER(u.email) = LOWER(:email)', { email: claims.email.trim() })
      .andWhere('u.portalUserId IS NULL')
      .getOne();
    if (!byEmail) return null;
    await users.update(byEmail.id, { portalUserId: claims.sub });
    this.log.log(`Account ${byEmail.id} linked to portal user ${claims.sub}`);
    return byEmail;
  }
}
