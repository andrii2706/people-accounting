import { type CanActivate, type ExecutionContext, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PortalKeysService } from '../auth/portal-keys.service.js';
import { acceptServiceToken, type ServiceScope } from '../platform/contracts/session.js';
import { INTEGRATION_MODULE, SERVICE_SCOPE } from './integration.constants.js';

/**
 * A request of the portal itself (not of a person): «Authorization: Bearer <service token>» — a JWT ES256 with the
 * pinned ticket key of the portal, for this module, with the scope of the route, living not longer than a minute.
 * The routes are @Public() for the session guard; this guard is their only check.
 */
@Injectable()
export class ServiceTokenGuard implements CanActivate {
  private readonly logger = new Logger(ServiceTokenGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly keys: PortalKeysService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const scope = this.reflector.getAllAndOverride<ServiceScope | undefined>(SERVICE_SCOPE, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest<Request>();
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    // one answer for every refusal: nothing to learn about the keys or the claims from outside
    const refuse = (why: string) => {
      this.logger.warn(`Запит порталу відхилено: ${why}`);
      return new UnauthorizedException('Потрібен службовий токен порталу');
    };
    if (!scope) throw refuse('маршрут без області доступу');
    if (!token) throw refuse('без токена');
    const claims = await this.keys.verify(token).catch((err: Error) => {
      throw refuse(err.message);
    });
    if (!acceptServiceToken(claims, INTEGRATION_MODULE, scope))
      throw refuse('не той токен (тип, модуль, область, строк)');
    return true;
  }
}
