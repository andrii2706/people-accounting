/** Where and in what mode the application runs — decides whether the service worker is registered. */
export interface ServiceWorkerContext {
  production: boolean;
  browser: boolean;
  doc: Document;
}

/** The content hashes of main-….js and styles-….css: a new build → a new worker URL → a new cache. */
export function buildId(doc: Document): string {
  const files = [...doc.querySelectorAll('script[src], link[rel="stylesheet"][href]')].map(
    (el) => el.getAttribute('src') ?? el.getAttribute('href') ?? '',
  );
  const hashes = files
    .map((f) => /(?:^|\/)(?:main|styles)-([A-Za-z0-9_-]{8})\.(?:js|css)$/.exec(f)?.[1])
    .filter(Boolean);
  return hashes.join('.') || 'dev';
}

/**
 * Registers public/sw.js (offline page + hashed shell files, never the API or pages — see the file).
 * Only in a production build in the browser: never during SSR, in `ng serve` or in the tests.
 * The URL is relative to <base href>, so the worker's scope is the application («/» or «/oblik/»).
 */
export function registerServiceWorker({
  production,
  browser,
  doc,
}: ServiceWorkerContext): Promise<ServiceWorkerRegistration | undefined> | null {
  const container = doc.defaultView?.navigator.serviceWorker;
  if (!production || !browser || !container) return null;
  const url = new URL(`sw.js?v=${encodeURIComponent(buildId(doc))}`, doc.baseURI).href;
  // after the page has loaded: the worker must not compete with the first render
  return new Promise((resolve) => {
    const register = () => container.register(url).then(resolve, () => resolve(undefined)); // no worker — the app works as before
    if (doc.readyState === 'complete') register();
    else doc.defaultView?.addEventListener('load', register, { once: true });
  });
}
