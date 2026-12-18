import http from 'node:http';
import type { ApiErrorBody, ApiResponse } from '../interfaces/e2e-signup.interface.js';

/**
 * One simulated browser: its own cookies and its own loopback address. It sends what the Angular app sends through
 * the dev proxy (frontend/proxy.conf.json, apiInterceptor): same-origin JSON requests with the session cookie —
 * Origin equal to the API host and Sec-Fetch-Site: same-origin, which the csrfGuard of main.ts accepts. There is no
 * XSRF token in this app.
 */
export class Browser {
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly api: URL,
    /** The source address («127.a.b.c»); null — the default one. */
    private readonly localAddress: string | null,
  ) {}

  get<T = unknown>(path: string) {
    return this.request<T>('GET', path);
  }

  post<T = unknown>(path: string, body: unknown = {}) {
    return this.request<T>('POST', path, body);
  }

  hasCookies() {
    return this.cookies.size > 0;
  }

  request<T>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
    const headers: Record<string, string> = {
      host: this.api.host,
      origin: this.api.origin,
      'sec-fetch-site': 'same-origin',
      accept: 'application/json, */*',
    };
    if (payload) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(payload.length);
    }
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const ipv6 = this.api.hostname === '[::1]' || this.api.hostname === '::1';

    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: ipv6 ? '::1' : '127.0.0.1',
          port: Number(this.api.port || 80),
          path: `${this.api.pathname.replace(/\/$/, '')}${path}`,
          method,
          headers,
          ...(this.localAddress && !ipv6 ? { localAddress: this.localAddress } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            this.keepCookies(res.headers['set-cookie']);
            const bytes = Buffer.concat(chunks);
            const isJson = String(res.headers['content-type'] ?? '').includes('application/json');
            let json: T | null = null;
            if (isJson && bytes.length) {
              try {
                json = JSON.parse(bytes.toString('utf8')) as T;
              } catch {
                json = null;
              }
            }
            resolve({ status: res.statusCode ?? 0, headers: res.headers, json, bytes });
          });
        },
      );
      req.setTimeout(30_000, () => req.destroy(new Error(`${method} ${path}: no answer in 30 s`)));
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  private keepCookies(setCookie: string[] | undefined) {
    for (const line of setCookie ?? []) {
      const [pair, ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => {
        const [k, v = ''] = a.trim().split('=');
        if (k.toLowerCase() === 'max-age') return Number(v) <= 0;
        if (k.toLowerCase() === 'expires') return new Date(v).getTime() < Date.now();
        return false;
      });
      if (expired || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}

/** The `code` and the message of an error answer. */
export function apiError(res: ApiResponse): { code: string; message: string } {
  const body = res.json as Partial<ApiErrorBody> | null;
  const message = Array.isArray(body?.message) ? body.message.join('; ') : (body?.message ?? '');
  return { code: body?.code ?? '', message };
}

/** A plain GET outside the API (the fake ЄДР). */
export function getJson(url: URL): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        let json: unknown = null;
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode ?? 0, json });
      });
    });
    req.setTimeout(5_000, () => req.destroy(new Error(`${url.host}: no answer in 5 s`)));
    req.on('error', reject);
  });
}

/** DELETE outside the API (clears the list of lookups of the fake ЄДР). */
export function deleteUrl(url: URL): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'DELETE' }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', reject);
    req.end();
  });
}
