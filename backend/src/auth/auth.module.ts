import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthGuard } from '../common/guards/auth.guard.js';
import { SsoController } from './sso.controller.js';
import { loadEnv } from '../config/env.js';
import { User } from '../users/user.entity.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { MfaService } from './mfa.service.js';
import { PortalKeysService } from './portal-keys.service.js';
import { SessionService } from './session.service.js';

@Global()
@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([User]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: loadEnv().jwtSecret,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    // global request limit; /auth/login has a stricter one (see @Throttle in the controller)
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      errorMessage: 'Забагато спроб. Зачекайте хвилину й спробуйте знову.',
    }),
  ],
  // SsoController — the entrance from the portal (SSO); its own sign-in stays in AuthController
  controllers: [AuthController, SsoController],
  providers: [
    SessionService,
    MfaService,
    PortalKeysService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [JwtModule, SessionService, MfaService, PortalKeysService],
})
export class AuthModule {}
