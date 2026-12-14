import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { createHash } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { join } from 'node:path';
import { themeFromCookieHeader, withThemeAttribute } from '@mr/ui';
import { LOCAL_API_URL } from './app/shared/constants/dev.constants';

const browserDistFolder = join(import.meta.dirname, '../browser');

/**
 * Where the application lives on its domain: «/» (the domain to itself, as on Firebase App Hosting) or
 * «/oblik/» behind the gateway of the domain with several applications (portal, kadry, docs). Must match the
 * <base href> of the build: `ng build --base-href /oblik/`.
 */
const basePath = `/${(process.env['APP_BASE_PATH'] ?? '/').replace(/^\/+|\/+$/g, '')}/`.replace(
  '//',
  '/',
);
const apiPath = `${basePath}api`;
/**
 * Digital Asset Links of the Android app (Google Play, TWA). Always at the root of the domain, whatever the base
 * path; the API answers it from ANDROID_PACKAGE_NAME / ANDROID_CERT_SHA256 (404 when they are not set).
 */
const ASSET_LINKS_PATH = '/.well-known/assetlinks.json';

/** Google metadata server (Cloud Run / App Hosting): project number, region, ID tokens. */
async function metadata(path: string): Promise<string> {
  const res = await fetch(`http://metadata.google.internal/computeMetadata/v1/${path}`, {
    headers: { 'Metadata-Flavor': 'Google' },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`metadata ${path}: HTTP ${res.status}`);
  return (await res.text()).trim();
}

/**
 * NestJS API address.
 * 1) API_INTERNAL_URL, if set (local development, docker compose, another domain);
 * 2) in Google Cloud (App Hosting / Cloud Run) — the address of the Cloud Run service is computed:
 *    https://<API_SERVICE>-<project number>.<region>.run.app. Nothing needs to be copied into
 *    apphosting.yaml, so an updated copy of the repository cannot break the address;
 * 3) otherwise — the local API (LOCAL_API_URL, :3400).
 */
async function resolveApiTarget(): Promise<string> {
  const configured = process.env['API_INTERNAL_URL']?.trim();
  if (configured && !configured.includes('REPLACE')) return configured.replace(/\/+$/, '');
  if (!process.env['K_SERVICE']) return LOCAL_API_URL; // not in Google Cloud
  const service = process.env['API_SERVICE'] || 'military-registry-api';
  try {
    const projectNumber = await metadata('project/numeric-project-id');
    // "projects/123456789/regions/us-east4" → "us-east4"
    const region =
      process.env['API_REGION'] || (await metadata('instance/region')).split('/').pop();
    return `https://${service}-${projectNumber}.${region}.run.app`;
  } catch (err) {
    console.error('Не вдалося визначити адресу API — задайте API_INTERNAL_URL', err);
    return LOCAL_API_URL;
  }
}

const apiTarget = await resolveApiTarget();
/**
 * The API on Cloud Run is closed to the internet (no allUsers in the run.invoker role).
 * The SSR server calls it on behalf of its service account: an ID token from the metadata server
 * is sent in X-Serverless-Authorization (Authorization stays free — the user session lives in a cookie).
 */
const useGoogleIdToken = process.env['API_AUTH'] === 'google-id-token';
/** Allowed hosts for SSR (SSRF/host-header protection): NG_ALLOWED_HOSTS=hr.company.ua,localhost */
const allowedHosts = (process.env['NG_ALLOWED_HOSTS'] ?? 'localhost')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

/** Where frames may be loaded from (IIT signing widget). */
const frameSrc = (process.env['CSP_FRAME_SRC'] ?? 'https://eu.iit.com.ua')
  .split(/[ ,]+/)
  .filter(Boolean);

/**
 * Optional list of allowed networks (office, VPN): ALLOWED_CLIENT_CIDRS=203.0.113.0/24,2001:db8::/48.
 * When set, the app does not open at all from other addresses (403), not even the sign-in page.
 */
const allowedNetworks = (() => {
  const raw = (process.env['ALLOWED_CLIENT_CIDRS'] ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  if (!raw.length) return null;
  const list = new BlockList();
  for (const cidr of raw) {
    const [addr, prefix] = cidr.split('/');
    const type = isIP(addr) === 6 ? 'ipv6' : 'ipv4';
    if (prefix) list.addSubnet(addr, Number(prefix), type);
    else list.addAddress(addr, type);
  }
  return list;
})();

const app = express();
app.disable('x-powered-by');
/**
 * gzip for pages, static files and API answers (proxied below): the employee list of a thousand people
 * is ~1.5 MB of JSON, ~0.1 MB compressed. Server-sent events and already compressed files are skipped.
 */
app.use(compression({ threshold: 1024 }));
/**
 * How many proxies are in front of this server (Cloud Run / App Hosting — 1). It determines req.ip,
 * which we pass to the API as the client IP (for sign-in throttling and the audit log).
 */
app.set('trust proxy', Number(process.env['TRUST_PROXY_HOPS'] ?? 1));
const angularApp = new AngularNodeAppEngine({ allowedHosts });

if (allowedNetworks) {
  app.use((req, res, next) => {
    // public by design (package name and certificate fingerprint): Google checks it from its own addresses
    if (req.path === ASSET_LINKS_PATH) return next();
    const ip = (req.ip ?? '').replace(/^::ffff:/, '');
    const type = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
    if (ip && (allowedNetworks.check(ip, type) || ip === '127.0.0.1')) return next();
    res
      .status(403)
      .type('text/plain; charset=utf-8')
      .send('Доступ дозволено лише з мережі компанії.');
  });
}

/**
 * Content-Security-Policy. Scripts only from our own origin; inline scripts generated by SSR
 * (event replay etc.) are allowed by a SHA-256 hash computed for every response (see below).
 * An arbitrary injected <script> or onclick=… via XSS will not run.
 */
const CSP_BASE = [
  "default-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `frame-src 'self' ${frameSrc.join(' ')}`,
  "frame-ancestors 'none'",
  // the service worker (sw.js) and the web app manifest — only from our own origin
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');
const csp = (scriptHashes: string[] = []) =>
  `${CSP_BASE}; script-src 'self'${scriptHashes.map((h) => ` '${h}'`).join('')}`;

/** Hashes of inline scripts in the HTML (JSON blocks like ng-state are not executed and need no hash). */
function inlineScriptHashes(html: string) {
  const hashes = new Set<string>();
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [, attrs, body] = m;
    if (
      /\bsrc\s*=/i.test(attrs) ||
      /type\s*=\s*["']?application\/(ld\+)?json/i.test(attrs) ||
      !body
    )
      continue;
    hashes.add(`sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}`);
  }
  return [...hashes];
}

app.use(
  helmet({
    contentSecurityPolicy: false, // задаємо самі — з хешами інлайн-скриптів
    crossOriginEmbedderPolicy: false,
    // the e-signature widget (IIT) opens from another origin
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    referrerPolicy: { policy: 'no-referrer' },
    xFrameOptions: { action: 'deny' },
    strictTransportSecurity: { maxAge: 63_072_000, includeSubDomains: true },
  }),
);
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', csp());
  next();
});
app.use((_req, res, next) => {
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(self), hid=(self)',
  );
  next();
});

let cachedToken: { value: string; expiresAt: number } | null = null;

async function googleIdToken(audience: string): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const value = await metadata(
    `instance/service-accounts/default/identity?audience=${encodeURIComponent(audience)}`,
  );
  const payload = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString()) as {
    exp: number;
  };
  cachedToken = { value, expiresAt: payload.exp * 1000 };
  return value;
}

async function withServiceToken(req: Request, res: Response, next: NextFunction) {
  // the client cannot smuggle in its own service token
  delete req.headers['x-serverless-authorization'];
  // we set X-Forwarded-* ourselves: the client must not spoof its IP or host
  req.headers['x-forwarded-for'] = req.ip ?? '';
  req.headers['x-forwarded-host'] = req.host;
  req.headers['x-forwarded-proto'] = req.protocol;
  if (!useGoogleIdToken) return next();
  try {
    req.headers['x-serverless-authorization'] = `Bearer ${await googleIdToken(apiTarget)}`;
    next();
  } catch (err) {
    console.error('Не вдалося отримати ID-токен для API', err);
    res.status(502).json({ statusCode: 502, message: 'Сервіс тимчасово недоступний' });
  }
}
app.use(apiPath, withServiceToken);

/** assetlinks.json lives in the API (outside its /api prefix); the full path is kept (app.get does not strip it). */
app.get(
  ASSET_LINKS_PATH,
  withServiceToken,
  createProxyMiddleware({
    target: apiTarget,
    changeOrigin: true,
    xfwd: false,
    proxyTimeout: 10_000,
  }),
);

/**
 * The browser works with one origin, so the httpOnly session cookie needs no CORS
 * and is not accessible to JavaScript. Host is changed to the API host (required by Cloud Run),
 * while the browser's Origin is kept — the backend checks it (CSRF).
 */
app.use(
  apiPath,
  createProxyMiddleware({
    target: `${apiTarget}/api`,
    changeOrigin: true,
    xfwd: false, // заголовки X-Forwarded-* вже виставлено вище
    proxyTimeout: 60_000,
  }),
);

app.use(
  basePath,
  express.static(browserDistFolder, {
    index: false,
    redirect: false,
    setHeaders(res, path) {
      // files with a hash in the name (main-ABCD1234.js) are immutable — cache for a year; others briefly
      const hashed = /-[A-Za-z0-9_-]{8}\.(js|css|mjs|woff2)$/.test(path);
      // the service worker and the manifest are checked on every visit — a new build is picked up at once
      const revalidate = /(^|[\\/])(sw\.js|manifest\.webmanifest)$/.test(path);
      res.setHeader(
        'Cache-Control',
        hashed
          ? 'public, max-age=31536000, immutable'
          : revalidate
            ? 'no-cache'
            : 'public, max-age=3600',
      );
    },
  }),
);

app.use((req, res, next) => {
  // pages contain personal data — no caching by intermediate proxies/CDN
  res.setHeader('Cache-Control', 'private, no-store');
  angularApp
    .handle(req)
    .then(async (response) => {
      if (!response) return next();
      if (!response.headers.get('content-type')?.includes('text/html') || !response.body) {
        return writeResponseToNodeResponse(response, res);
      }
      // light or dark as the person chose (cookie mr_mode): drawn right away, no flash of the other theme
      const html = withThemeAttribute(
        await response.text(),
        themeFromCookieHeader(req.headers.cookie),
      );
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', csp(inlineScriptHashes(html)));
      return writeResponseToNodeResponse(
        new Response(html, { status: response.status, statusText: response.statusText, headers }),
        res,
      );
    })
    .catch(next);
});

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) throw error;
    console.log(
      `SSR: http://localhost:${port}${basePath}  ·  API → ${apiTarget}${useGoogleIdToken ? ' (IAM)' : ''}`,
    );
  });
}

export const reqHandler = createNodeRequestHandler(app);
