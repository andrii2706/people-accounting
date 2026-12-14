#!/usr/bin/env node
/**
 * The icons of the installable application (manifest.webmanifest, Google Play TWA), drawn from the mark of the
 * application (frontend/public/favicon.svg):
 *   frontend/public/icons/icon-192.png, icon-512.png   — «any»: the mark as it is, transparent corners;
 *   frontend/public/icons/icon-maskable-512.png        — «maskable»: full-bleed background, the shield inside the
 *                                                         safe zone (a circle of 80 %), Android cuts any shape out of it.
 *
 * No image library in the project: the SVG is rendered by headless Chrome / Edge (already on a developer machine).
 *   node scripts/pwa-icons.mjs                 (CHROME_PATH=… to point at another Chromium)
 * Run it again only when favicon.svg changes; the PNG files are committed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'frontend', 'public');
const outDir = join(publicDir, 'icons');

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const browser = BROWSERS.find((b) => existsSync(b));
if (!browser) {
  console.error('Не знайдено Chrome / Edge / Chromium. Вкажіть шлях: CHROME_PATH=… node scripts/pwa-icons.mjs');
  process.exit(1);
}

const favicon = readFileSync(join(publicDir, 'favicon.svg'), 'utf8');

/** The maskable variant: the gradient fills the whole square, the shield shrinks into the safe zone. */
function maskableSvg(svg) {
  const defs = svg.match(/<defs>[\s\S]*?<\/defs>/)?.[0] ?? '';
  const shield = [...svg.matchAll(/<path\b[^>]*\/>/g)].map((m) => m[0]).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${defs}
<rect width="32" height="32" fill="url(#bg)"/>
<g transform="translate(16 16) scale(0.72) translate(-16 -15.9)">${shield}</g></svg>`;
}

function render(svg, size, file) {
  const work = mkdtempSync(join(tmpdir(), 'pwa-icon-'));
  try {
    const page = join(work, 'icon.html');
    writeFileSync(
      page,
      `<!doctype html><html><head><style>html,body{margin:0;background:transparent}` +
        `svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`,
    );
    const out = join(work, 'icon.png');
    const run = spawnSync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--default-background-color=00000000',
        `--user-data-dir=${join(work, 'profile')}`,
        `--window-size=${size},${size}`,
        `--screenshot=${out}`,
        pathToFileURL(page).href,
      ],
      { stdio: 'pipe', timeout: 60_000 },
    );
    if (!existsSync(out)) {
      console.error(run.stderr?.toString() || run.error);
      throw new Error(`Не вдалося намалювати ${file}`);
    }
    const png = readFileSync(out);
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    if (w !== size || h !== size) throw new Error(`${file}: ${w}×${h} замість ${size}×${size}`);
    writeFileSync(join(outDir, file), png);
    console.log(`${file}  ${size}×${size}  ${png.length} B`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

mkdirSync(outDir, { recursive: true });
render(favicon, 192, 'icon-192.png');
render(favicon, 512, 'icon-512.png');
render(maskableSvg(favicon), 512, 'icon-maskable-512.png');
