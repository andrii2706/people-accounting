/**
 * DataSource for the TypeORM CLI (migrations).
 *   npm run migration:generate -- src/database/migrations/Name
 *   npm run migration:run
 */
import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { dbPoolMax } from '../config/env.js';
import { ENTITIES } from './entities.js';
import { MIGRATIONS } from './migrations/index.js';

export function buildDataSourceOptions(env: NodeJS.ProcessEnv = process.env): DataSourceOptions {
  return {
    type: 'postgres',
    // Cloud SQL via socket: postgres://user:pass@/military?host=/cloudsql/PROJECT:REGION:INSTANCE
    url: env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/military',
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTableName: 'migrations',
    synchronize: false,
    logging: env.DB_LOGGING === 'true',
    // JIT off: the queries here are small, but the eager relations make the planner's estimate large on fresh
    // tables, and compiling a query took ~1 s per call (e.g. the queue of changes for the TCK) for a few rows
    // max: the pool of one process (DB_POOL_MAX); idle connections are closed after 30 s, so an instance that
    // had a burst does not keep holding slots of the small Cloud SQL tier
    extra: { options: '-c jit=off', max: dbPoolMax(env.DB_POOL_MAX), idleTimeoutMillis: 30_000 },
  };
}

export default new DataSource(buildDataSourceOptions());
