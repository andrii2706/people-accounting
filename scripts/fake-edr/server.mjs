#!/usr/bin/env node
/**
 * «Імітація ЄДР» — a local stand-in for the free ЄДР service, to try the company sign-up without the real register.
 * Only fictitious companies and people. Node 20+, no dependencies. Listens on 127.0.0.1 only.
 *
 *   npm run fake:edr                → http://127.0.0.1:3499/?egrpou=40000011
 *
 * backend/.env (local only):  COMPANY_REGISTRY_URL=http://localhost:3499/?egrpou={code}
 *
 * The answer has the shape of the real service (name, name_short, address, director, status — what
 * backend/src/legal-entities/utils/registry.utils.ts reads):
 *   40000011, 40000022 → head ТЕСТЕНКО ТЕСТ ТЕСТОВИЧ  (the default test key: npm run dev:sign)
 *   40000077           → head ІНШЕНКО ІНША ІВАНІВНА   (the test key --profile other)
 *   40000033           → another head (the key is «not the head»)
 *   40000044           → terminated
 *   40000066           → 503 (the register is down)
 *   anything else      → 404
 *
 * GET /__lookups — the codes asked since the start (codes and times only): lets a test prove the API uses this
 * stand-in and not the real register. DELETE /__lookups clears the list.
 */
import http from 'node:http';

const PORT = Number(process.env.FAKE_EDR_PORT ?? 3499);
const HOST = '127.0.0.1';

const company = (code, short, director, status = 'зареєстровано') => ({
  egrpou: code,
  name: `ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ «${short}»`,
  name_short: `ТОВ «${short}»`,
  address: '01001, м. Київ, вул. Тестова, буд. 1',
  director,
  kved_number: '62.01',
  kved: 'Комп’ютерне програмування',
  status,
});

const HEAD = 'ТЕСТЕНКО ТЕСТ ТЕСТОВИЧ';
const OTHER_HEAD = 'ІНШЕНКО ІНША ІВАНІВНА';

const COMPANIES = {
  40000011: company('40000011', 'ТЕСТОВА КОМПАНІЯ', HEAD),
  40000022: company('40000022', 'ДРУГА ТЕСТОВА КОМПАНІЯ', HEAD),
  40000033: company('40000033', 'ЧУЖА ТЕСТОВА КОМПАНІЯ', 'ЧУЖЕНКО ЧУЖИЙ ЧУЖОВИЧ'),
  40000044: company('40000044', 'ПРИПИНЕНА ТЕСТОВА КОМПАНІЯ', HEAD, 'припинено'),
  40000077: company('40000077', 'ІНША ТЕСТОВА КОМПАНІЯ', OTHER_HEAD),
};
const DOWN = new Set(['40000066']);

/** The codes asked since the start — no other data. */
const lookups = [];

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  if (url.pathname === '/__lookups') {
    if (req.method === 'DELETE') lookups.length = 0;
    return send(res, 200, lookups);
  }
  if (req.method !== 'GET' || url.pathname !== '/') return send(res, 404, { error: 'not found' });

  const code = (url.searchParams.get('egrpou') ?? '').trim();
  lookups.push({ code, at: new Date().toISOString() });
  if (DOWN.has(code)) {
    console.log(`${code} → 503`);
    return send(res, 503, { error: 'service unavailable' });
  }
  const found = COMPANIES[code];
  console.log(`${code || '(empty)'} → ${found ? 200 : 404}`);
  if (!found) return send(res, 404, { error: 'not found' });
  return send(res, 200, found);
});

server.listen(PORT, HOST, () => {
  console.log(`Імітація ЄДР: http://${HOST}:${PORT}/?egrpou=40000011`);
  console.log(`backend/.env:  COMPANY_REGISTRY_URL=http://localhost:${PORT}/?egrpou={code}`);
});
