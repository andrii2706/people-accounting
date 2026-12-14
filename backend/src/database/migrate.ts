/**
 * Runs migrations as a separate process (Cloud Run Job before deploying a new API version):
 *   node dist/database/migrate.js
 */
import 'reflect-metadata';
import { loadEnv } from '../config/env.js';
import { AppLogger, loggingOptions } from '../platform/logging/index.js';
import dataSource from './data-source.js';

const logger = new AppLogger(loggingOptions('military-registry-migrate'));

async function main() {
  loadEnv(); // configuration check, including encryption keys (needed by data migrations)
  await dataSource.initialize();
  const applied = await dataSource.runMigrations({ transaction: 'each' });
  logger.log(
    applied.length ? `Migrations applied: ${applied.map((m) => m.name).join(', ')}` : 'No new migrations',
    'Migrations',
  );
  await dataSource.destroy();
}

main().catch((err: unknown) => {
  logger.fatal('Migrations failed', err instanceof Error ? err : new Error(String(err)), 'Migrations');
  process.exit(1);
});
