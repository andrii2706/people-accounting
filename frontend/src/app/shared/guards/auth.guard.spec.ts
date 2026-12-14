import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type UrlTree } from '@angular/router';
import type { AuthUser } from '../interfaces/auth.interface';
import { AuthService } from '../services/auth.service';
import { PLATFORM_ID } from '@angular/core';
import {
  accountantGuard,
  adminGuard,
  authGuard,
  guestGuard,
  managerGuard,
  moduleGuard,
  passwordChangeGuard,
  staffGuard,
} from './auth.guard';

const user = (patch: Partial<AuthUser> = {}) =>
  ({
    id: 'u1',
    email: 'hr@company.ua',
    fullName: 'Кадровик',
    role: 'HR',
    mustChangePassword: false,
    ...patch,
  }) as AuthUser;

function setup(current: AuthUser | null) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { ensureLoaded: () => Promise.resolve(current) } },
    ],
  });
  return TestBed.inject(Router);
}

const run = (guard: typeof authGuard, url = '/employees') =>
  TestBed.runInInjectionContext(() => guard({} as never, { url } as never)) as Promise<
    boolean | UrlTree
  >;

const urlOf = (result: boolean | UrlTree, router: Router) =>
  typeof result === 'boolean' ? result : router.serializeUrl(result);

describe('auth guards', () => {
  it('без входу веде на /login і запам’ятовує, куди йшли', async () => {
    const router = setup(null);
    expect(urlOf(await run(authGuard, '/employees/42'), router)).toBe(
      '/login?returnUrl=%2Femployees%2F42',
    );
  });

  it('пропускає користувача, який увійшов', async () => {
    setup(user());
    expect(await run(authGuard)).toBe(true);
  });

  it('налаштування — лише адміністратору', async () => {
    const router = setup(user());
    expect(urlOf(await run(adminGuard), router)).toBe('/');
    TestBed.resetTestingModule();
    setup(user({ role: 'ADMIN' }));
    expect(await run(adminGuard)).toBe(true);
  });

  it('сторінка входу — лише для тих, хто не увійшов', async () => {
    const router = setup(user());
    expect(urlOf(await run(guestGuard), router)).toBe('/');
  });

  it('з тимчасовим паролем пускає лише в профіль', async () => {
    const router = setup(user({ mustChangePassword: true }));
    expect(urlOf(await run(passwordChangeGuard, '/employees'), router)).toBe('/profile');
    expect(await run(passwordChangeGuard, '/profile')).toBe(true);
  });
});

describe('бухгалтер (лише оплата й реквізити)', () => {
  const accountant = () => user({ role: 'ACCOUNTANT', legalEntityId: 'le1' });

  it('реєстр (меню, працівники, списки, друк) закрито — веде на «Мої оплати»', async () => {
    const router = setup(accountant());
    expect(urlOf(await run(accountantGuard, '/'), router)).toBe('/account/subscription');
    expect(urlOf(await run(accountantGuard, '/employees'), router)).toBe('/account/subscription');
  });

  it('інших не зупиняє', async () => {
    for (const role of ['HR', 'DIRECTOR', 'ENTITY_ADMIN', 'ADMIN'] as const) {
      TestBed.resetTestingModule();
      setup(user({ role, legalEntityId: 'le1' }));
      expect(await run(accountantGuard)).toBe(true);
    }
  });

  it('особистий кабінет (оплата) відкритий — бухгалтер не постачальник', async () => {
    setup(accountant());
    expect(await run(staffGuard, '/account/subscription')).toBe(true);
  });

  it('картка юрособи й користувачі — не для нього', async () => {
    const router = setup(accountant());
    expect(urlOf(await run(managerGuard, '/settings/users'), router)).toBe('/settings');
  });

  it('тимчасовий пароль — його профіль в особистому кабінеті', async () => {
    const router = setup({ ...accountant(), mustChangePassword: true });
    expect(urlOf(await run(passwordChangeGuard, '/account/subscription'), router)).toBe(
      '/account/profile',
    );
    expect(await run(passwordChangeGuard, '/account/profile')).toBe(true);
  });
});

describe('moduleGuard (an account of the domain without «Військовий облік»)', () => {
  function onServer(current: AuthUser | null) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AuthService, useValue: { ensureLoaded: () => Promise.resolve(current) } },
      ],
    });
    return TestBed.inject(Router);
  }

  it('з військовим обліком — пропускає', async () => {
    const router = onServer(user({ modules: ['oblik', 'kadry'] }));
    expect(urlOf(await run(moduleGuard), router)).toBe(true);
  });

  it('лише інші модулі — сервер віддає сторінку «не підключено», браузер піде на портал', async () => {
    const router = onServer(user({ modules: ['kadry'] }));
    expect(urlOf(await run(moduleGuard), router)).toBe('/no-module');
  });
});
