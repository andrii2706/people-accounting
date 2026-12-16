/**
 * Test signature for development and QA — NOT a qualified e-signature and has no legal force.
 * Signs with the test key of a profile (backend/.dev-kep/<profile>.json, made on first use, git-ignored)
 * and writes a detached CAdES signature (.p7s) next to the file:
 *
 *   npm run dev:sign -- "Повідомлення 12.docx"                 →  "Повідомлення 12.docx.p7s" (profile demo)
 *   npm run dev:sign -- zayava.txt --profile other             →  the head of 40000077 of the fake ЄДР
 *   npm run dev:sign -- zayava.txt --profile personal          →  the head of 40000011, a personal key (no code)
 *   npm run dev:sign -- zayava.txt --profile x --edrpou 40000022 --name "ПРІЗВИЩЕ ІМ'Я ПО БАТЬКОВІ"
 *
 * Flags: --profile <name> (demo), --name, --edrpou, --drfo, --title, --org — the certificate subject;
 * --new — a new key for the profile. The default profile is the head of 40000011 (scripts/fake-edr).
 * The resulting .p7s can be uploaded on the letter page, the sign-up and the offer page (KEP_VERIFIER=basic).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_DEV_PROFILE } from './constants/dev-kep.constants.js';
import type { DevIdentity } from './interfaces/dev-kep.interface.js';
import { loadOrCreateProfile, signDetached } from './utils/dev-kep.utils.js';

const FLAGS: Record<string, keyof DevIdentity> = {
  '--name': 'fullName',
  '--edrpou': 'edrpou',
  '--drfo': 'drfo',
  '--title': 'title',
  '--org': 'organization',
};

function parseArgs(argv: string[]) {
  const identity: Partial<DevIdentity> = {};
  let profile = DEFAULT_DEV_PROFILE;
  let recreate = false;
  let file: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--new') recreate = true;
    else if (arg === '--profile') profile = argv[++i] ?? '';
    else if (FLAGS[arg]) identity[FLAGS[arg]] = argv[++i] ?? '';
    else if (arg.startsWith('--')) throw new Error(`Невідомий параметр ${arg}`);
    else file ??= arg;
  }
  return { file, profile, identity, recreate };
}

try {
  const { file, profile, identity, recreate } = parseArgs(process.argv.slice(2));
  if (!file) throw new Error('Вкажіть файл: npm run dev:sign -- <файл.docx> [--profile demo]');
  const key = await loadOrCreateProfile(profile, identity, recreate);
  const signature = await signDetached(new Uint8Array(readFileSync(file)), key);
  writeFileSync(`${file}.p7s`, signature);
  console.log(`Тестовий підпис (не КЕП): ${file}.p7s`);
  console.log(
    `  профіль ${key.name}${key.created ? ' (новий ключ)' : ''}: ${key.identity.fullName}, ЄДРПОУ ${key.identity.edrpou}`,
  );
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
}
