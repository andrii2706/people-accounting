/**
 * Service worker of «Військовий облік» — deliberately minimal (registered only by production builds,
 * see src/app/shared/utils/service-worker.utils.ts).
 *
 * What it keeps on the device — ONLY files without personal data:
 *   • offline.html — the «Немає з’єднання…» page shown when a page cannot be loaded;
 *   • the static files of the application shell with a content hash in the name (main-ABCD1234.js,
 *     styles-…css, fonts) — immutable, the same for every user.
 * What it NEVER keeps: API answers (any path with /api/ — the browser handles them without this worker),
 * pages (HTML is rendered on the server with the user's data — always from the network), other origins,
 * anything that is not GET.
 *
 * The cache is per build: the page registers «sw.js?v=<hashes of main/styles>»; a new build → a new script URL →
 * the worker updates and deletes the caches of the previous builds.
 */
const CACHE_PREFIX = 'oblik-shell-';
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `${CACHE_PREFIX}${VERSION}`;
const OFFLINE_URL = new URL('offline.html', self.registration.scope).href;

/** The same rule as the Cache-Control «immutable» of the SSR server (src/server.ts). */
const HASHED_ASSET = /-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|woff2?)$/;
/** The API of the application («/api/…», «/oblik/api/…») and the sign-in service of the domain. */
const API_PATH = /\/api(?:\/|$)/;

/** Whether the worker may answer this request at all (everything else goes to the network as without it). */
function handled(request) {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (API_PATH.test(url.pathname)) return false;
  return true;
}

/** Only immutable shell files that were answered in full by our own server. */
function storable(request, response) {
  return (
    HASHED_ASSET.test(new URL(request.url).pathname) &&
    request.mode !== 'navigate' &&
    response.ok &&
    response.type === 'basic' &&
    !/no-store|private/i.test(response.headers.get('Cache-Control') || '')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!handled(request)) return;

  // pages: always from the network, never stored; without the network — the offline page
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((offline) => offline || Response.error()),
      ),
    );
    return;
  }

  if (!HASHED_ASSET.test(new URL(request.url).pathname)) return;
  // shell files: from the cache, otherwise from the network (and kept for the next time)
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (storable(request, response)) cache.put(request, response.clone());
            return response;
          }),
      ),
    ),
  );
});
