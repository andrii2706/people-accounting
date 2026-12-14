import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC } from '../common/constants/auth.constants.js';
import { loadEnv } from '../config/env.js';
import { AssetLinksController, assetLinksOf } from './asset-links.controller.js';
import { HANDLE_ALL_URLS } from './pwa.constants.js';

// fictional values: a package of the example company and two made-up fingerprints
const PACKAGE = 'ua.example.oblik';
const FP1 = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':');
const FP2 = Array.from({ length: 32 }, () => 'AB').join(':');
const dev = { ...process.env, NODE_ENV: 'development' } as NodeJS.ProcessEnv;

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The controller as main.ts mounts it: global «api» prefix, assetlinks excluded — with a fresh loadEnv cache. */
async function serve(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  const { AssetLinksController: Fresh } = await import('./asset-links.controller.js');
  const { ROOT_ROUTES } = await import('./pwa.constants.js');
  const moduleRef = await Test.createTestingModule({ controllers: [Fresh] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api', { exclude: ROOT_ROUTES });
  await app.init();
  return request(app.getHttpServer());
}

describe('assetlinks.json: зміст', () => {
  it('без пакета чи відбитка — null (застосунку в Google Play немає)', () => {
    expect(assetLinksOf({ androidPackageName: '', androidCertSha256: [] })).toBeNull();
    expect(assetLinksOf({ androidPackageName: PACKAGE, androidCertSha256: [] })).toBeNull();
    expect(assetLinksOf({ androidPackageName: '', androidCertSha256: [FP1] })).toBeNull();
  });

  it('пакет і кілька відбитків — одне твердження handle_all_urls', () => {
    expect(assetLinksOf({ androidPackageName: PACKAGE, androidCertSha256: [FP1, FP2] })).toEqual([
      {
        relation: [HANDLE_ALL_URLS],
        target: { namespace: 'android_app', package_name: PACKAGE, sha256_cert_fingerprints: [FP1, FP2] },
      },
    ]);
  });

  it('доступний без входу', () => {
    const handler = Object.getOwnPropertyDescriptor(AssetLinksController.prototype, 'assetLinks')?.value;
    expect(Reflect.getMetadata(IS_PUBLIC, handler)).toBe(true);
  });
});

describe('assetlinks.json: змінні середовища', () => {
  it('відбитки через кому, у будь-якому регістрі — великими літерами', () => {
    const env = loadEnv({
      ...dev,
      ANDROID_PACKAGE_NAME: PACKAGE,
      ANDROID_CERT_SHA256: ` ${FP1.toLowerCase()}, ${FP2} `,
    });
    expect(env.androidPackageName).toBe(PACKAGE);
    expect(env.androidCertSha256).toEqual([FP1, FP2]);
  });

  it('без змінних — порожньо', () => {
    const env = loadEnv(dev);
    expect(env.androidPackageName).toBe('');
    expect(env.androidCertSha256).toEqual([]);
  });

  it('неправильний пакет, відбиток або лише одна змінна — застосунок не стартує з поясненням', () => {
    expect(() => loadEnv({ ...dev, ANDROID_PACKAGE_NAME: 'oblik', ANDROID_CERT_SHA256: FP1 })).toThrow(
      'ANDROID_PACKAGE_NAME',
    );
    expect(() => loadEnv({ ...dev, ANDROID_PACKAGE_NAME: PACKAGE, ANDROID_CERT_SHA256: 'AB:CD' })).toThrow(
      'ANDROID_CERT_SHA256',
    );
    expect(() => loadEnv({ ...dev, ANDROID_PACKAGE_NAME: PACKAGE })).toThrow('set together');
  });
});

describe('GET /.well-known/assetlinks.json (у корені домену, не під /api)', () => {
  it('без ANDROID_PACKAGE_NAME / ANDROID_CERT_SHA256 — 404', async () => {
    const http = await serve({ ANDROID_PACKAGE_NAME: '', ANDROID_CERT_SHA256: '' });
    await http.get('/.well-known/assetlinks.json').expect(404);
  });

  it('зі змінними — JSON з пакетом і відбитками; під /api його немає', async () => {
    const http = await serve({ ANDROID_PACKAGE_NAME: PACKAGE, ANDROID_CERT_SHA256: `${FP1},${FP2}` });
    const res = await http.get('/.well-known/assetlinks.json').expect(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    expect(res.body[0].target).toEqual({
      namespace: 'android_app',
      package_name: PACKAGE,
      sha256_cert_fingerprints: [FP1, FP2],
    });
    await http.get('/api/.well-known/assetlinks.json').expect(404);
  });
});
