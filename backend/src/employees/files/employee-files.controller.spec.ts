import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { FakeDb } from '../../../test/fake-db.js';
import { HR } from '../../../test/fixtures.js';
import type { SessionService } from '../../auth/session.service.js';
import type { BillingService } from '../../billing/billing.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import type { OfferGateService } from '../../subscriptions/offer-gate.service.js';
import type { SubscriptionGateService } from '../../subscriptions/subscription-gate.service.js';
import { User } from '../../users/user.entity.js';
import type { UserRole } from '../../shared/interfaces/auth.interface.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { EmployeesService } from '../employees.service.js';
import type { LegalEntitiesService } from '../../legal-entities/legal-entities.service.js';
import { EmployeeRulesController } from '../rules/employee-rules.controller.js';
import { EmployeeFilesController } from './employee-files.controller.js';
import type { EmployeeFilesService } from './employee-files.service.js';

/** The real guard over the real decorators of the controller methods: who gets through. */
async function verdict(role: UserRole, controller: object, method: string, httpMethod = 'GET') {
  const db = new FakeDb();
  db.getRepository(User).seed({
    id: 'u1',
    email: 'u@example.com',
    fullName: 'Тестовий Користувач',
    role,
    legalEntityId: 'le1',
    isActive: true,
    tokenVersion: 1,
    mustChangePassword: false,
    passwordChangedAt: new Date(),
    modules: ['oblik'],
  } as never);
  const guard = new AuthGuard(
    {
      cookieName: 'mr_session',
      verify: vi.fn(async () => ({ sub: 'u1', ver: 1, sst: 1, via: 'password' })),
      isExpiredAbsolutely: vi.fn(() => false),
      clear: vi.fn(),
      shouldRefresh: vi.fn(() => false),
    } as unknown as SessionService,
    new Reflector(),
    db.getRepository(User) as never,
    { gate: vi.fn(async () => 'OK') } as unknown as SubscriptionGateService,
    { accepted: vi.fn(async () => true) } as unknown as OfferGateService,
    { sessionGate: vi.fn(async () => ({ gate: 'ok', contact: '' })) } as unknown as BillingService,
  );
  const proto = (controller as { prototype: Record<string, () => unknown> }).prototype;
  const ctx = {
    getHandler: () => proto[method],
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({ cookies: { mr_session: 't' }, method: httpMethod }),
      getResponse: () => ({}),
    }),
  } as unknown as ExecutionContext;
  return guard.canActivate(ctx).then(
    () => 'passed',
    (e: { status?: number; getStatus?: () => number }) => e.getStatus?.() ?? e.status,
  );
}

describe('доступ до копій ВОД і правил — як до картки працівника', () => {
  const routes: [object, string, string][] = [
    [EmployeeFilesController, 'list', 'GET'],
    [EmployeeFilesController, 'upload', 'POST'],
    [EmployeeFilesController, 'download', 'GET'],
    [EmployeeFilesController, 'remove', 'DELETE'],
    [EmployeeFilesController, 'caseInventory', 'GET'],
    [EmployeeRulesController, 'rulesDocx', 'GET'],
    [EmployeeRulesController, 'rulesSheet', 'GET'],
    [EmployeeRulesController, 'acknowledge', 'POST'],
  ];

  it('бухгалтер — 403 на кожному маршруті', async () => {
    for (const [controller, method, http] of routes) {
      expect(await verdict('ACCOUNTANT', controller, method, http), method).toBe(403);
    }
  });

  it('кадровик, директор, адміністратор юрособи — пропускає', async () => {
    for (const role of ['HR', 'DIRECTOR', 'ENTITY_ADMIN'] as const) {
      for (const [controller, method, http] of routes) {
        expect(await verdict(role, controller, method, http), `${role} ${method}`).toBe('passed');
      }
    }
  });
});

describe('EmployeeFilesController: картка іншої юрособи', () => {
  it('спершу перевірка доступу до картки — файли чужої картки не віддаються', async () => {
    const employees = {
      assertAccess: vi.fn(async () => {
        throw new Error('Працівника не знайдено');
      }),
    } as unknown as EmployeesService;
    const files = { list: vi.fn(), download: vi.fn(), remove: vi.fn(), upload: vi.fn() };
    const controller = new EmployeeFilesController(
      files as unknown as EmployeeFilesService,
      employees,
      {} as LegalEntitiesService,
      {} as AuditService,
    );
    const id = '11111111-1111-4111-8111-111111111111';
    await expect(controller.list(id, 'le1')).rejects.toThrow('не знайдено');
    await expect(controller.download(id, id, HR, 'le1')).rejects.toThrow('не знайдено');
    await expect(controller.remove(id, id, HR, 'le1')).rejects.toThrow('не знайдено');
    await expect(controller.upload(id, undefined, HR, 'le1')).rejects.toThrow('не знайдено');
    expect(files.list).not.toHaveBeenCalled();
    expect(files.download).not.toHaveBeenCalled();
    expect(files.remove).not.toHaveBeenCalled();
    expect(files.upload).not.toHaveBeenCalled();
  });
});
