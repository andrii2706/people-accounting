import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { databaseLabel } from './database/utils/database-label.utils.js';
import { AppModule } from './app.module.js';
import { DbExceptionFilter } from './common/filters/db-exception.filter.js';
import { csrfGuard, noStore } from './common/middleware/security.middleware.js';
import { validationExceptionFactory } from './common/validators/validators.js';
import { loadEnv } from './config/env.js';
import { ROOT_ROUTES } from './pwa/pwa.constants.js';
import { UsersService } from './users/users.service.js';
import { AppLogger, logProcessFailures, loggingOptions, requestLogger } from './platform/logging/index.js';

async function bootstrap() {
  // the log first: JSON lines for Cloud Logging in production, readable ones locally; no personal data in either
  const logger = new AppLogger(loggingOptions('military-registry-api'));
  // the static Logger too (the configuration warnings come before Nest starts)
  Logger.overrideLogger(logger);
  logProcessFailures(logger);
  // configuration first — if something is missing, exit with a clear message
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    logger.fatal((err as Error).message, 'Config');
    process.exit(1);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger });
  app.disable('x-powered-by');
  if (env.trustProxyHops > 0) app.set('trust proxy', env.trustProxyHops);
  // everything under /api, except /.well-known/assetlinks.json at the root of the domain (Google Play app)
  app.setGlobalPrefix('api', { exclude: ROOT_ROUTES });
  // one line per request (method, route template, status, time) — first, so it sees every answer
  app.use(requestLogger(logger));

  app.use(
    helmet({
      contentSecurityPolicy: env.swagger ? false : undefined,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use(cookieParser());
  app.use('/api', noStore);
  app.use('/api', csrfGuard(env.appOrigins));
  app.useBodyParser('json', { limit: '2mb' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      // the request class names the fields in messages; values are never echoed back
      validationError: { target: true, value: false },
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter(), new DbExceptionFilter());

  // CORS only for local development; in production the frontend goes through the proxy on the same origin
  if (env.corsOrigins.length) app.enableCors({ origin: env.corsOrigins, credentials: true });

  if (env.swagger) {
    const config = new DocumentBuilder()
      .setTitle('Військовий облік — API')
      .setDescription('Облік призовників, військовозобов’язаних та резервістів на підприємстві')
      .setVersion('0.2.0')
      .addCookieAuth(env.cookieName)
      .build();
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config));
  }

  // First administrator from the environment — so there is someone to sign in after deployment.
  if (env.adminEmail && env.adminPassword) {
    await app.get(UsersService).ensureAdmin(env.adminEmail, env.adminPassword, env.adminName);
  }

  await app.listen(env.port);
  Logger.log(
    `API (military-registry-api) listening on port ${env.port}${env.swagger ? ` · Swagger: http://localhost:${env.port}/api/docs` : ''}`,
    'Bootstrap',
  );
  // which database the accounts are in — the password reset (npm run password:reset) prints the same line
  if (!env.isProduction) Logger.log(`Database: ${databaseLabel()}`, 'Bootstrap');
}
await bootstrap();
