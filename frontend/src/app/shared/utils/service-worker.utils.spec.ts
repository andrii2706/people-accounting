import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
// the worker itself as text — it is a plain script in public/, run below in a fake worker scope
import swSource from '../../../../public/sw.js' with { loader: 'text' };
import { provideServiceWorker } from './service-worker.provider';
import { buildId, registerServiceWorker } from './service-worker.utils';

/** A document with a service worker container whose register() is a spy. */
function fakeDocument(readyState: DocumentReadyState = 'complete') {
  const register = vi.fn().mockResolvedValue({ scope: 'https://hr.example.ua/oblik/' });
  const listeners: Record<string, () => void> = {};
  const doc = document.implementation.createHTMLDocument('Військовий облік');
  doc.head.innerHTML =
    '<base href="https://hr.example.ua/oblik/">' +
    '<link rel="stylesheet" href="styles-ABCD1234.css">' +
    '<script src="main-EFGH5678.js" type="module"></script>';
  Object.defineProperty(doc, 'readyState', { value: readyState });
  Object.defineProperty(doc, 'defaultView', {
    value: {
      navigator: { serviceWorker: { register } },
      addEventListener: (type: string, fn: () => void) => (listeners[type] = fn),
    },
  });
  return { doc, register, listeners };
}

describe('реєстрація service worker', () => {
  it('версія — хеші main і styles поточної збірки; без них — «dev»', () => {
    expect(buildId(fakeDocument().doc)).toBe('ABCD1234.EFGH5678');
    expect(buildId(document.implementation.createHTMLDocument(''))).toBe('dev');
  });

  it('поза продакшн-збіркою — не реєструється', () => {
    const { doc, register } = fakeDocument();
    expect(registerServiceWorker({ production: false, browser: true, doc })).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('на сервері (SSR) — не реєструється', () => {
    const { doc, register } = fakeDocument();
    expect(registerServiceWorker({ production: true, browser: false, doc })).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('браузер без service worker — нічого не робить', () => {
    const doc = document.implementation.createHTMLDocument('');
    Object.defineProperty(doc, 'defaultView', { value: { navigator: {} } });
    expect(registerServiceWorker({ production: true, browser: true, doc })).toBeNull();
  });

  it('продакшн у браузері — sw.js відносно <base href> з версією збірки, після завантаження сторінки', async () => {
    const { doc, register, listeners } = fakeDocument('loading');
    const pending = registerServiceWorker({ production: true, browser: true, doc });
    expect(register).not.toHaveBeenCalled();
    listeners['load']();
    await pending;
    expect(register).toHaveBeenCalledWith('https://hr.example.ua/oblik/sw.js?v=ABCD1234.EFGH5678');
  });

  it('провайдер на сервері (і в dev-режимі тестів) нічого не реєструє', () => {
    const { doc, register } = fakeDocument();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: DOCUMENT, useValue: doc },
        provideServiceWorker(),
      ],
    });
    TestBed.inject(PLATFORM_ID);
    expect(register).not.toHaveBeenCalled();
  });
});

/** public/sw.js in a fake worker scope: what it answers and what it keeps. */
function runWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const store = new Map<string, Response>();
  const put = vi.fn((req: { url: string }, res: Response) => store.set(req.url, res));
  const cache = {
    add: vi.fn(async (req: { url: string }) => store.set(req.url, new Response('offline'))),
    match: async (req: { url: string } | string) =>
      store.get(typeof req === 'string' ? req : req.url),
    put,
  };
  const deleted: string[] = [];
  const caches = {
    open: async () => cache,
    match: async (url: string) => store.get(url),
    keys: async () => ['oblik-shell-old', 'oblik-shell-v1', 'other-app'],
    delete: async (key: string) => deleted.push(key),
  };
  // an answer of our own origin, as the browser types it («basic»)
  const network = vi.fn(async () => {
    const res = new Response('body', {
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
    });
    return Object.defineProperty(res, 'type', { value: 'basic' });
  });
  const self = {
    location: new URL('https://hr.example.ua/oblik/sw.js?v=v1'),
    registration: { scope: 'https://hr.example.ua/oblik/' },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
  };
  class FakeRequest {
    constructor(
      public url: string,
      public init?: object,
    ) {}
  }
  new Function('self', 'caches', 'fetch', 'Request', swSource)(self, caches, network, FakeRequest);

  /** Dispatches a fetch; returns what the worker answered with (undefined — it did not answer). */
  async function request(url: string, init: { method?: string; mode?: string } = {}) {
    let answer: Promise<Response> | undefined;
    const req = { url, method: init.method ?? 'GET', mode: init.mode ?? 'cors' };
    listeners['fetch']({ request: req, respondWith: (r: Promise<Response>) => (answer = r) });
    return answer && (await answer);
  }
  return { listeners, request, network, put, deleted, store };
}

describe('public/sw.js: що кешується', () => {
  it('API — завжди мимо service worker (і /api/…, і /oblik/api/…), будь-який метод', async () => {
    const sw = runWorker();
    expect(swSource).toMatch(/\/api/);
    for (const url of [
      'https://hr.example.ua/oblik/api/employees',
      'https://hr.example.ua/api/auth/me',
      'https://hr.example.ua/oblik/api/files/main-ABCD1234.js',
    ]) {
      expect(await sw.request(url)).toBeUndefined();
      expect(await sw.request(url, { mode: 'navigate' })).toBeUndefined();
    }
    expect(await sw.request('https://hr.example.ua/oblik/x', { method: 'POST' })).toBeUndefined();
    expect(sw.put).not.toHaveBeenCalled();
  });

  it('сторінки — лише з мережі, не зберігаються; без мережі — сторінка «Немає з’єднання»', async () => {
    const sw = runWorker();
    let install: Promise<unknown> = Promise.resolve();
    sw.listeners['install']({ waitUntil: (p: Promise<unknown>) => (install = p) });
    await install;
    await sw.request('https://hr.example.ua/oblik/employees/1', { mode: 'navigate' });
    expect(sw.put).not.toHaveBeenCalled();
    sw.network.mockRejectedValueOnce(new TypeError('offline'));
    const offline = await sw.request('https://hr.example.ua/oblik/employees/1', {
      mode: 'navigate',
    });
    expect(await offline?.text()).toBe('offline');
    expect([...sw.store.keys()]).toEqual(['https://hr.example.ua/oblik/offline.html']);
  });

  it('зберігаються лише файли оболонки з хешем; кеш попередніх збірок видаляється', async () => {
    const sw = runWorker();
    await sw.request('https://hr.example.ua/oblik/main-ABCD1234.js');
    expect(sw.put).toHaveBeenCalledTimes(1);
    expect(await sw.request('https://hr.example.ua/oblik/manifest.webmanifest')).toBeUndefined();
    expect(await sw.request('https://other.example.ua/main-ABCD1234.js')).toBeUndefined();
    let activate: Promise<unknown> = Promise.resolve();
    sw.listeners['activate']({ waitUntil: (p: Promise<unknown>) => (activate = p) });
    await activate;
    expect(sw.deleted).toEqual(['oblik-shell-old']);
  });
});
