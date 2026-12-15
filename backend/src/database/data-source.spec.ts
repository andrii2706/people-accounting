import { describe, expect, it } from 'vitest';
import { buildDataSourceOptions } from './data-source.js';

const extraOf = (env: NodeJS.ProcessEnv) =>
  (buildDataSourceOptions(env) as { extra: { max: number; idleTimeoutMillis: number } }).extra;

describe('пул з’єднань (DB_POOL_MAX)', () => {
  it('без змінної — 10, простій закриває з’єднання за 30 с', () => {
    expect(extraOf({})).toMatchObject({ max: 10, idleTimeoutMillis: 30_000 });
  });

  it('зі змінної — стільки, скільки задано', () => {
    expect(extraOf({ DB_POOL_MAX: '4' }).max).toBe(4);
  });

  it('поза 1–20 — помилка, а не мовчазне значення за замовчуванням', () => {
    expect(() => buildDataSourceOptions({ DB_POOL_MAX: '25' })).toThrow(/DB_POOL_MAX/);
  });
});
