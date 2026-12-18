# Signed documents as PDF, all mailed to the vendor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sign-up statement, the offer acceptance and the bilateral service contract are formed (or uploaded) as
PDF, signed and verified over the exact stored bytes, and every signed one is mailed to `contractsEmails` through
the generalised `contract_mail_outbox`.

**Architecture:** One deterministic PDF renderer (`pdfkit` + embedded Noto Serif) turns the existing content
builders' blocks into bytes; the bytes are stored once at «Сформувати…» and every later step (download, verify,
mail) reads them from the storage via `documentKey`. The outbox gets `kind` + `sourceId`, and `ContractMailService`
loads a `ContractSource` per kind; sign-up approval and the new `ServiceContract` queue rows the same way the offer
does. Three parts, each green on its own and suitable as its own PR: **A** = spec §0, **B** = §1–§2, **C** = §3.

**Tech Stack:** NestJS 12 + TypeORM 1 (PostgreSQL), vitest with the in-memory `test/wiring.js` DB, Angular
(signals, `@mr/ui`), `pdfkit` (runtime), `unpdf` (devDependency, text extraction in tests and `e2e:signup` only).

**Spec:** `docs/superpowers/specs/2026-12-18-signed-documents-mail.md`

## Global Constraints

- No hard-coded mail address anywhere; recipients only via `ContractMailService.recipients()` (`contractsEmails`, else active vendors).
- Attachments are the stored bytes exactly as signed, read from `StorageService`; never rebuilt from DB text.
- Letter body: document type, entity short name + code, signer name, KEP level, signed-at in Kyiv time, the document id. No comments, descriptions, checklists, employee data, РНОКПП.
- The signing only queues an outbox row in its transaction; `deliverSoon` runs after the commit and never throws; `CONTRACT_MAIL_MAX_ATTEMPTS` applies.
- Logs carry ids and statuses only.
- Storage is write-once (`LocalDriver` flag `wx`, GCS `ifGenerationMatch: 0`): never `put` the same key twice.
- PDF: A4, margins 20 mm (≈ 56.69 pt), body 11 pt, headings bold, line spacing ≈ 1.3, footer «Документ № {id} · сторінка N з M», CreationDate = ModDate = `meta.createdAt`, trailer `/ID` derived from the document id, no timestamp in Producer.
- Old `.txt` rows stay valid: names and MIME follow the stored key's extension; no migration of signed files.
- The service contract is accepted only when the upload starts with `%PDF-`.
- Fonts: Noto Serif Regular + Bold (`.ttf`) and `OFL.txt` in `backend/assets/fonts/`.
- Local only: no push; migrations run up **and** down on the local DB; no `.dev-kep/`, `.env` or test output committed.
- Code style: interfaces in `src/shared/interfaces/*.interface.ts`, constants in `*.constants.ts`, utils in `utils/*.utils.ts`; comments in English, user-facing copy in Ukrainian.

## Review Focus

1. **Page reload / second «Сформувати документ» on the offer page** — the same open document (id + bytes) comes back, so a `.p7s` made over the first download still verifies. This was the root cause of «хеш не збігається»: `TermsComponent.document` lives only in memory and `OfferService.document()` always inserted a new row. Pinned by the A5 test `re-forming returns the same document`.
2. **The entity card changes while an offer document is open** (head renamed, address edited) — the old document must not be reused; a new one is formed. Pinned by A5 `a changed card forms a new document`.
3. **Old `.txt` signatures after deploy** — download zip, mail attachments and «Надіслати ще раз» keep `.txt` names and `text/plain`. Pinned by A7 `legacy .txt keeps its names and type` and B2 `SIGNUP legacy .txt`.
4. **Mail is not configured locally** — rows stay `PENDING`, `attempts = 0`, and the vendor page says «не надіслано — пошту не налаштовано». Pinned by B4 frontend test and B5 e2e step.
5. **A bot (hidden `website` field) or anyone spamming «Сформувати заяву»** — bots get a rendered PDF but nothing is written to the write-once storage. Pinned by A4 `bot statement is not stored`.

---

# Part A — every document is PDF (spec §0)

### Task A1: Deterministic PDF renderer

**Files:**
- Create: `backend/assets/fonts/NotoSerif-Regular.ttf`, `backend/assets/fonts/NotoSerif-Bold.ttf`, `backend/assets/fonts/OFL.txt` (from `https://github.com/notofonts/notofonts.github.io/tree/main/fonts/NotoSerif/hinted/ttf` and the family's `OFL.txt`)
- Create: `backend/src/documents/utils/pdf-document.utils.ts`, `backend/src/documents/documents.constants.ts`, `backend/src/shared/interfaces/pdf.interface.ts`
- Modify: `backend/package.json` (dep `pdfkit`, devDeps `@types/pdfkit`, `unpdf`), `backend/Dockerfile` (add `COPY --from=build /app/assets ./assets` next to the `kep` copy), `backend/src/common/constants/mime.constants.ts` (`PDF_MIME = 'application/pdf'`)
- Test: `backend/src/documents/utils/pdf-document.utils.spec.ts`

**Interfaces:**
- Produces (`pdf.interface.ts`):
  ```ts
  export type PdfBlock =
    | { type: 'heading'; text: string }
    | { type: 'paragraph'; text: string }
    | { type: 'gap' }
    | { type: 'rule' }
    | { type: 'signature'; party: string; signer: string };
  export interface PdfDocumentInput { title: string; blocks: PdfBlock[] }
  export interface PdfMeta { createdAt: Date; id: string }
  ```
- Produces (`pdf-document.utils.ts`): `renderPdf(doc: PdfDocumentInput, meta: PdfMeta): Promise<Buffer>`; `documentText(doc: PdfDocumentInput): string` — the plain text for the `document` column (title, then blocks; `heading`/`paragraph` → their text, `gap` → empty line, `rule` → `'────────────────────────────────────────'`, `signature` → `{party}\n{signer}\nПідписано КЕП`; consecutive empty lines collapsed; trailing `\n`).
- Produces (`documents.constants.ts`): `PDF_FONT_REGULAR`, `PDF_FONT_BOLD` (resolved with `resolve(process.cwd(), 'assets/fonts/…')`), `PDF_MARGIN_PT = 56.69`, `PDF_BODY_PT = 11`, `PDF_LINE_GAP = 3.3` (11 pt × 0.3).

- [ ] **Step 1: Write the failing tests** in `pdf-document.utils.spec.ts` (use `extractText` from `unpdf`, `mergePages: true`):
  - `renders equal bytes for equal input` — two `renderPdf(DOC, META)` calls → `a.equals(b)`.
  - `another id gives another trailer ID` — the `/ID [<…>` match of `latin1` text differs for ids `…01`/`…02`.
  - `starts with %PDF- and sets the dates` — `subarray(0,5)` is `%PDF-`; the text holds `/CreationDate (D:20261218` and `/ModDate (D:20261218` for `createdAt = 2026-12-18T10:00:00Z`.
  - `extracted text holds the content, the footer and the signature block` — contains the title, a Cyrillic paragraph (`'ТОВ «Вигадана компанія» ґ є ї ʼ'`), `'Документ № ' + META.id + ' · сторінка 1 з '`, `'Підписано КЕП'`.
  - `a long document numbers every page` — 300 paragraphs → text contains `сторінка 2 з N` and `сторінка N з N` with the same N.
  - `documentText flattens the blocks` — exact expected string for a 5-block input.
- [ ] **Step 2: Run** `npm --prefix backend test -- pdf-document.utils` → FAIL (module missing).
- [ ] **Step 3: Implement.** `new PDFDocument({ size: 'A4', margin: PDF_MARGIN_PT, bufferPages: true, info: { Title, Subject: 'Документ № ' + id, CreationDate: createdAt, ModDate: createdAt } })` — pdfkit derives the trailer `/ID` from `info` (verified in a probe: equal input → equal bytes, other id → other `/ID`). Register both fonts by name; collect `data` chunks, resolve on `end`. Footer: after the content, loop `bufferedPageRange()`, `switchToPage(i)`, write at the bottom margin with `lineBreak: false` and temporarily `doc.page.margins.bottom = 0` so it does not add a page.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(documents): deterministic PDF renderer with an embedded Cyrillic font`.

### Task A2: Statement and offer content as blocks

**Files:**
- Modify: `backend/src/signup/utils/statement.utils.ts`, `backend/src/subscriptions/utils/offer-document.utils.ts`, `backend/src/signup/signup.constants.ts` (`statementFileName` → `.pdf`)
- Test: `backend/src/subscriptions/utils/offer-document.utils.spec.ts`, new `backend/src/signup/utils/statement.utils.spec.ts`

**Interfaces:**
- Consumes: `PdfDocumentInput`, `documentText` (A1).
- Produces: `buildStatement(s: SignupStatementInput): PdfDocumentInput` (title `'ЗАЯВА'`, the same sentences as today, signature block `{ party: 'Заявник: юридична особа, код за ЄДРПОУ {edrpou}', signer: 'Керівник (за кваліфікованим сертифікатом)' }`); `buildOfferDocument(input: OfferDocumentInput): PdfDocumentInput` (title = `terms.title`, then `Редакція від {version}`, intro, sections as `heading` + `paragraph`s, `rule`, heading `'ЗАЯВА ПРО ПРИЙНЯТТЯ (АКЦЕПТ) ПУБЛІЧНОЇ ОФЕРТИ'`, the acceptance lines as today, signature block `{ party: 'Замовник: {fullName}', signer: '{headPosition} {headName}' }`).

- [ ] **Step 1: Update the existing spec + add the statement spec** so they assert on `documentText(build…(…))`: contains `'ЗАЯВА'`, the code, the e-mail, `Номер заяви: {id}`; the offer contains `Редакція від 2026-11-12`, `'ЗАЯВА ПРО ПРИЙНЯТТЯ (АКЦЕПТ)'`, the entity full name, code, `Директор Тестенко Тест Тестович`, `'Підписано КЕП'`; no line is `undefined`; the empty address line is absent.
- [ ] **Step 2: Run** `npm --prefix backend test -- statement.utils offer-document.utils` → FAIL.
- [ ] **Step 3: Implement** both builders returning blocks (wording unchanged; the `'────…'` line becomes a `rule` block).
- [ ] **Step 4: Run** → PASS. Then `npm --prefix backend run typecheck` — expected errors only in `signup.service.ts` and `offer.service.ts` (fixed in A4/A5; do not commit until they are fixed — A2–A5 go in one commit if the typecheck must stay green).
- [ ] **Step 5:** Continue to A3 (commit together with A5).

### Task A3: `documentKey` on the signed rows

**Files:**
- Create: `backend/src/database/migrations/1793630000000-SignedPdfDocuments.ts`; register in `backend/src/database/migrations/index.ts`
- Modify: `backend/src/signup/signup-request.entity.ts`, `backend/src/subscriptions/offer-signature.entity.ts`
- Create: `backend/src/documents/utils/signed-document.utils.ts`
- Test: `backend/src/documents/utils/signed-document.utils.spec.ts`

**Interfaces:**
- Produces: column `documentKey varchar(300) NULL` on `signup_requests` and `offer_signatures` (entity field `documentKey: string | null`, doc comment: «The PDF offered for signing, in the storage; null — a legacy text row (`document` is the signed text)»). Down migration drops both.
- Produces (`signed-document.utils.ts`):
  - `signedBytes(row: { documentKey: string | null; document: string }, storage: Pick<StorageService, 'get'>): Promise<Buffer>` — stored bytes when `documentKey`, else `Buffer.from(document, 'utf8')`.
  - `documentFileType(key: string): { ext: '.pdf' | '.txt'; mime: string }` — from the key with any trailing `.p7s` removed; `.pdf` → `PDF_MIME`, else `.txt` + `TEXT_MIME`.

- [ ] **Step 1: Failing tests:** `signedBytes` reads the storage for a keyed row and never touches `document`; returns UTF-8 text for a legacy row. `documentFileType('offers/e/x.pdf.p7s')` → `.pdf`/`application/pdf`; `('signups/x/statement.txt.p7s')` → `.txt`/`text/plain; charset=utf-8`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** utils + migration + entity fields. **Step 4: Run** → PASS; run `npm --prefix backend run migration:run` then `migration:revert` then `migration:run` on the local DB → all succeed.

### Task A4: Sign-up statement as stored PDF

**Files:**
- Modify: `backend/src/signup/signup.service.ts` (`statement`, `sign`, `keepProof`)
- Test: `backend/src/signup/signup.service.spec.ts`

**Interfaces:**
- Consumes: `buildStatement`, `renderPdf`, `documentText`, `signedBytes`, `PDF_MIME`.
- Behaviour:
  - `statement(dto, ip)`: a PENDING, unexpired request with the same `edrpou` + lower-cased `email` and a `documentKey` → return it (same id, stored bytes, `fileName = statementFileName(edrpou)`) instead of creating a new one. Otherwise save the row, render once (`meta = { id, createdAt }`), `storage.put('signups/{id}/statement.pdf', pdf, PDF_MIME)` and update `document = documentText(…)`, `documentSha256 = sha256(pdf)`, `documentKey`. A bot (`dto.website`) gets the rendered bytes but **no** `put` and `documentKey = null`.
  - `sign`: verifies `kep.verify(await signedBytes(request, storage), signature)`.
  - `keepProof`: keyed row → `put('{documentKey}.p7s', der)` only, returns that key; legacy row → today's `.txt` + `.txt.p7s` writes.

- [ ] **Step 1: Failing tests** (existing spec's fake KEP + storage map):
  - `statement is a stored PDF` — content decodes to bytes starting `%PDF-`; storage holds `signups/{id}/statement.pdf` with the same bytes; row `documentSha256 === sha256(bytes)`; `fileName` ends `.pdf`.
  - `re-forming with the same code and e-mail returns the same statement` — second call: same id and bytes, one row, one stored file.
  - `bot statement is not stored` — `website: 'x'` → no storage key, `documentKey` null.
  - `the signature is checked over the stored bytes` — the fake `kep.verify` receives exactly the stored buffer; a signature over a re-rendered PDF (different `createdAt`) is refused as `SIGNATURE_INVALID`.
  - `proof is statement.pdf.p7s`; `legacy text row still signs and keeps .txt proof`.
- [ ] **Step 2: Run** `npm --prefix backend test -- signup.service` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.

### Task A5: Offer acceptance as stored PDF, re-used while valid

**Files:**
- Modify: `backend/src/subscriptions/offer.service.ts`, `backend/src/shared/interfaces/subscription.interface.ts` (`OfferStatus.openDocument: boolean`; `OfferDocument.content` comment → «the exact PDF bytes»)
- Test: `backend/src/subscriptions/offer.service.spec.ts`

**Interfaces:**
- `document(user)`: find the newest PENDING row for (entity, `TERMS_VERSION`) with `documentKey`; rebuild `documentText(buildOfferDocument({ id: row.id, createdAt: row.createdAt, terms, entity }))` — equal to `row.document` → return the stored bytes; otherwise (or none) create a row, render, `put('offers/{entity}/{id}.pdf')`, save `document`, `documentSha256`, `documentKey`. `fileName = oferta-{edrpou}-{TERMS_VERSION}.pdf` (`.txt` for a legacy row, via `documentFileType`).
- `sign`: `kep.verify(await signedBytes(row, storage), …)`; keyed row → only `put('{documentKey}.p7s')`, `signatureKey = '{documentKey}.p7s'`; legacy → as today.
- `status`: `openDocument` = a PENDING keyed row for this entity + version exists.

- [ ] **Step 1: Failing tests:**
  - `re-forming returns the same document` (regression for «хеш не збігається»): two `document()` calls → same id, byte-equal content; a signature made over the first content signs successfully.
  - `a changed card forms a new document` — change `headName` between calls → different id.
  - `document is a stored PDF` (bytes `%PDF-`, storage key, sha) and `the signature is checked over the stored bytes`; `an edited PDF is refused` (verify mock throws for any other buffer → 400 and the row stays PENDING).
  - `status.openDocument` true after `document()`, false after signing.
- [ ] **Step 2: Run** `npm --prefix backend test -- offer.service` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS, then `npm --prefix backend run typecheck` → clean.
- [ ] **Step 5: Commit** (A2–A5) `feat(kep): sign-up statement and offer acceptance as stored PDF, signed over the stored bytes`.

### Task A6: Frontend — PDF download, «Підпишіть саме цей файл», no new document on reload

**Files:**
- Modify: `frontend/src/app/shared/components/kep-sign/kep-sign.component.ts|.html`, `frontend/src/app/shared/utils/file.utils.ts`, `frontend/src/app/pages/account/terms/terms.component.ts|.html`, the frontend `OfferStatus` interface (`openDocument: boolean`), any text saying «(.txt)» in `frontend/src` (grep)
- Test: `kep-sign.component.spec.ts`, `file.utils.spec.ts`, `terms.component.spec.ts` (create if absent)

**Interfaces:**
- `documentMime(fileName: string): string` in `file.utils.ts` → `'application/pdf'` for `.pdf`, `'text/plain;charset=utf-8'` otherwise. `KepSignComponent.download()` = `saveBytes(fromBase64(doc.content), doc.fileName, documentMime(doc.fileName))` (already binary `Uint8Array` — keep it).
- Template: under the download button «Підпишіть саме цей файл: **{fileName}**. Не відкривайте й не зберігайте його повторно — підпис іншого файлу не приймемо.»
- `TermsComponent`: on init, when `data().status.openDocument && data().status.canSign`, call `form()` (it returns the open document; no new row).

- [ ] **Step 1: Failing tests:** `documentMime` cases; kep-sign `download saves the exact bytes as application/pdf` (spy `saveBytes`/`URL.createObjectURL`, Blob type and bytes equal `fromBase64(content)` for a non-ASCII byte sequence `[0x25,0x50,0x44,0x46,0x2d,0xe2,0x80,0x9c,0xff]`); hint text shows the file name; terms page loads the open document on init when `openDocument`.
- [ ] **Step 2: Run** `npm --prefix frontend run test:ci` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(frontend): KEP documents download as PDF; the open offer document survives a reload`.

### Task A7: Mail and vendor download follow the stored extension

**Files:**
- Modify: `backend/src/subscriptions/utils/contract-mail.utils.ts`, `backend/src/subscriptions/contract-mail.service.ts` (`letter`, `download`, `files`)
- Test: `backend/src/subscriptions/contract-mail.service.spec.ts`, `backend/src/subscriptions/utils/contract-mail.utils.spec.ts` (create if absent)

**Interfaces:**
- `contractFileNames(edrpou: string, termsVersion: string, ext: '.pdf' | '.txt')` → `{ document: base + ext, signature: base + ext + '.p7s' }`.
- `contractAttachments(names, document, signature, mime: string)`.
- `contractLetter` input gains `ext` and `documentId`; the text says `(${ext})` and adds `Номер документа: {documentId}`.
- `download` zip name: `names.document` with its extension replaced by `.zip`.

- [ ] **Step 1: Failing tests:** `PDF offer is mailed as .pdf + .pdf.p7s with application/pdf` (bytes equal storage); `legacy .txt keeps its names and type`; letter text contains `(.pdf)` and the signature id; zip name `oferta-…-2026-11-12.zip` for both.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (`documentFileType(signature.signatureKey)` picks ext + MIME). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(contract-mail): attachments and names follow the stored document's extension`.

### Task A8: `e2e:signup` on PDF + docs

**Files:**
- Modify: `backend/scripts/e2e-signup.ts` (steps 2, 8, intruder, 9), `docs/KEP.md` (the statement/offer are PDF; `dev:sign` signs the downloaded `.pdf`)

- [ ] **Step 1:** Step 2 asserts `bytes` start with `%PDF-` and checks the text from `extractText` (unpdf); signs the raw `bytes`. Step 8: same; `fileName` ends `-{E2E_TERMS_VERSION}.pdf`; a second `POST /terms/document` returns the same `id` and byte-equal content; keep `offer.bytes` (not text) and sign those in the intruder step and step 9.
- [ ] **Step 2: Run** (fake ЄДР + `start:dev` running) `npm --prefix backend run e2e:signup` twice → `N/N passed`, exit 0 both times.
- [ ] **Step 3: Run** `npm run check:backend && npm --prefix backend run format:check && npm run check:frontend` → green.
- [ ] **Step 4: Commit** `test(e2e): the sign-up statement and the offer are PDF end to end`. **Part A done.**

---

# Part B — generalised outbox, sign-up statements mailed (spec §1–§2)

### Task B1: Outbox migration `kind` + `sourceId`

**Files:**
- Create: `backend/src/database/migrations/1793640000000-ContractMailKinds.ts` (+ index registration)
- Modify: `backend/src/subscriptions/contract-mail-outbox.entity.ts`, `backend/src/shared/interfaces/subscription.interface.ts`, `backend/src/subscriptions/subscriptions.constants.ts`

**Interfaces:**
- Produces: `export type ContractMailKind = 'OFFER' | 'SIGNUP' | 'CONTRACT'`; `CONTRACT_MAIL_KIND = { OFFER: 'OFFER', SIGNUP: 'SIGNUP', CONTRACT: 'CONTRACT' } as const` (for `ParseEnumPipe`).
- Entity: `kind: ContractMailKind` (`varchar(16)`, default `'OFFER'`), `sourceId: string` (uuid) replacing `offerSignatureId`; index `UQ_contract_mail_outbox_auto` on `['kind', 'sourceId']` where `"requestedById" IS NULL`.
- `up`: add `kind` with `CHECK ("kind" IN ('OFFER','SIGNUP','CONTRACT'))`; drop `FK_contract_mail_outbox_signature` (the id is no longer always an offer signature); rename `offerSignatureId` → `sourceId`; drop + recreate `UQ_contract_mail_outbox_auto` on `("kind","sourceId") WHERE "requestedById" IS NULL`.
- `down`: `DELETE … WHERE "kind" <> 'OFFER'`; reverse index, rename back, re-add the FK (`ON DELETE CASCADE`), drop `kind`.

- [ ] **Step 1:** Write migration + entity changes; fix compile errors in `contract-mail.service.ts` by mechanical rename (`offerSignatureId` → `sourceId`, `kind: 'OFFER'` on create, `where` adds `kind: 'OFFER'`).
- [ ] **Step 2: Run** existing `contract-mail.service.spec.ts` (renamed fields in seeds) → PASS; local DB `migration:run` → `migration:revert` → `migration:run` → succeed; an existing OFFER row keeps `kind = 'OFFER'`.
- [ ] **Step 3: Commit** `feat(db): contract_mail_outbox has kind + sourceId (offers, sign-ups, contracts)`.

### Task B2: `ContractMailService` per kind

**Files:**
- Modify: `backend/src/subscriptions/contract-mail.service.ts`, `backend/src/subscriptions/utils/contract-mail.utils.ts`, `backend/src/subscriptions/subscriptions.constants.ts`, `backend/src/subscriptions/subscriptions.module.ts` (add `SignupRequest` to `forFeature`), `backend/src/subscriptions/offer.service.ts` (call `enqueue('OFFER', row.id, m)`)
- Test: `contract-mail.service.spec.ts`, `contract-mail.utils.spec.ts`

**Interfaces:**
- Produces (shared interface):
  ```ts
  export interface ContractSource {
    kind: ContractMailKind; id: string; legalEntityId: string;
    label: string;            // OFFER: termsVersion · SIGNUP: '' · CONTRACT: the contract number
    signedAt: Date; signerName: string; signerIssuer: string; kepLevel: KepLevel | null;
    documentKey: string;      // the stored document
    signatureKeys: string[];  // OFFER/SIGNUP: one; CONTRACT: [customer, vendor]
  }
  ```
- `enqueue(kind: ContractMailKind, sourceId: string, manager?: EntityManager): Promise<string | null>` — loads the source's `legalEntityId` through `manager` (or the repos), returns null when a `(kind, sourceId)` auto row exists. `queue()` is removed.
- `private source(kind, id, manager?): Promise<ContractSource>` — OFFER from `OfferSignature` (SIGNED), SIGNUP from `SignupRequest` (APPROVED, `legalEntityId`, `signatureKey`), CONTRACT from `ServiceContract` (Part C; until then throws `NotSigned`). `documentKey` = signature key minus `.p7s` for OFFER/SIGNUP.
- `attachments(source)`: `storage.get` of `documentKey` and every `signatureKeys` entry, names from `contractFileNames`.
- `contractFileNames(kind, input: { edrpou: string; label: string; ext: '.pdf' | '.txt' }): { document: string; signatures: string[] }` (replaces A7's 3-argument form; update its callers and tests) — SIGNUP `zayava-reiestratsiia-{edrpou}{ext}` + `…{ext}.p7s`; OFFER `oferta-{edrpou}-{label}{ext}` + `.p7s`; CONTRACT `dohovir-{label}-{edrpou}{ext}` + `dohovir-{label}-{edrpou}-zamovnyk.p7s`, `…-vykonavets.p7s`; ASCII-safe (`[^A-Za-z0-9._-]` → `-`).
- `CONTRACT_MAIL_SUBJECTS: Record<ContractMailKind, (name: string, edrpou: string, label: string) => string>` → `Заява про реєстрацію: {name}, ЄДРПОУ {code}` · `Акцепт оферти: {name}, ЄДРПОУ {code}` · `Договір про надання послуг № {label}: {name}, ЄДРПОУ {code}`; `CONTRACT_MAIL_TITLES` (first line of the body per kind).
- `resend(kind, sourceId, by)`, `download(kind, sourceId, by)`; audit entity per kind: `offer-signature` / `signup` / `service-contract`. Alert text: «підписаний документ» instead of «підписаною офертою».

- [ ] **Step 1: Failing tests:**
  - `enqueue is idempotent per (kind, sourceId)` — twice → one row; the same id with another kind → second row.
  - `SIGNUP attachments are the stored statement.pdf and .p7s byte for byte`; `SIGNUP legacy .txt` names/MIME; OFFER as A7.
  - `the body has the type, short name, code, signer, level, Kyiv time and document id` and **none** of: `'РНОКПП'`, `signerDrfoMasked`, the entity `comment`/`description` seeded with marker text, `'чек-лист'`.
  - `an SMTP failure on the last attempt leaves FAILED with a short error and deliverSoon does not throw`.
  - Subjects for each kind (exact strings).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm --prefix backend test -- contract-mail offer.service` → PASS.
- [ ] **Step 5: Commit** `feat(contract-mail): one outbox for every signed document kind`.

### Task B3: Approved sign-ups queue a `SIGNUP` letter

**Files:**
- Modify: `backend/src/signup/signup.service.ts` (`approve`)
- Test: `backend/src/signup/signup.service.spec.ts`

**Interfaces:**
- `SignupService` injects `ContractMailService` (exported by the `@Global` `SubscriptionsModule`).
- `approve`: after the user is registered, one `requests.manager.transaction(m => …)`: `update(LegalEntity, { headUserId })`, `update(SignupRequest, APPROVED …)`, `contractMail.enqueue('SIGNUP', request.id, m)`; after the commit `void this.contractMail.deliverSoon(letterId)`. `refuse` never enqueues.

- [ ] **Step 1: Failing tests:** `approved → exactly one SIGNUP row with the entity id`; `each refusal reason → no outbox row`; `a mail send that throws does not fail the approval` (mail mock rejects; `sign()` resolves with the success message).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(signup): the signed statement of an approved sign-up goes to the vendor's mailbox`.

### Task B4: Vendor «Договори» per document, with «Тип»

**Files:**
- Modify: `backend/src/subscriptions/vendor-billing.controller.ts`, `contract-mail.service.ts` (`view`), shared interfaces (backend + frontend), `frontend/src/app/shared/services/vendor-billing.service.ts`, `frontend/src/app/pages/vendor/subscriptions/vendor-subscriptions.component.ts|.html|.spec.ts`
- Test: `contract-mail.service.spec.ts` (view), `vendor-subscriptions.component.spec.ts`

**Interfaces:**
- `VendorContractRow` becomes `{ kind: ContractMailKind; sourceId: string | null; legalEntityId; entityName; edrpou; label: string; signedAt: Date | null; signerName: string; mail: VendorContractMail | null }`. Rows: every APPROVED sign-up with an entity, the latest SIGNED offer per entity, every SIGNED contract; an entity with no signed offer and no contract keeps one row `kind: 'OFFER', sourceId: null` («Не підписано»). Order: entity name (`uk`), then SIGNUP, OFFER, CONTRACT.
- Routes: `GET billing/contracts`; `GET billing/contracts/:kind/:id/download`; `POST billing/contracts/:kind/:id/resend` (`:kind` via `new ParseEnumPipe(CONTRACT_MAIL_KIND)`, `:id` via `ParseUUIDPipe`). The old `:signatureId` routes are removed and the frontend updated in the same commit.
- Frontend: column «Тип» (`CONTRACT_KIND_LABELS`: `SIGNUP` «Заява про реєстрацію», `OFFER` «Акцепт оферти», `CONTRACT` «Договір про надання послуг»); the mail badge for `PENDING` when `!mailConfigured` reads «не надіслано — пошту не налаштовано»; section title «Підписані документи»; intro text «(.pdf)». `track` by `kind + (sourceId ?? legalEntityId)`.

- [ ] **Step 1: Failing tests:** backend `view lists the sign-up statement next to the offer`; frontend `shows the type column`, `PENDING without mail reads «не надіслано — пошту не налаштовано»`, `resend calls /billing/contracts/SIGNUP/{id}/resend`.
- [ ] **Step 2: Run** backend + `npm --prefix frontend run test:ci` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(vendor): signed sign-up statements next to the offers, with their letters`.

### Task B5: e2e + docs

**Files:** `backend/scripts/e2e-signup.ts` (step 10), `docs/DEPLOYMENT.md` (mail section ≈ line 174), `docs/KEP.md`

- [ ] **Step 1:** Step 10 asserts the entity has exactly one `SIGNUP` row (`"sourceId"` = the request id) and one `OFFER` row (`"sourceId"` = the signature id), both `PENDING`, `attempts = 0` when mail is off. The SQL uses `"sourceId"`/`"kind"`. The e2e cleanup deletes outbox rows by `"legalEntityId"` (check it still does after the rename).
- [ ] **Step 2:** `DEPLOYMENT.md`: «Пошта для підписаних договорів» receives the signed sign-up statement, the offer acceptance and the service contract (PDF + `.p7s`); `SMTP_URL`, `MAIL_FROM` required; no address in code.
- [ ] **Step 3: Run** e2e twice → all pass; `npm run check:backend`, `format:check`, `npm run check:frontend` → green.
- [ ] **Step 4: Commit** `docs(mail): every signed document goes to contractsEmails; e2e checks SIGNUP + OFFER letters`. **Part B done.**

---

# Part C — the bilateral service contract (spec §3)

### Task C1: `ServiceContract` + `contractBasis` + the gate

**Files:**
- Create: `backend/src/subscriptions/service-contract.entity.ts`, migration `1793650000000-ServiceContracts.ts` (+ index)
- Modify: `backend/src/legal-entities/legal-entity.entity.ts`, `backend/src/subscriptions/offer-gate.service.ts`, `offer.service.ts` (`status`), shared interfaces, `subscriptions.module.ts`
- Test: `offer-gate.service.spec.ts`, `offer.service.spec.ts`

**Interfaces:**
- Table `service_contracts`: `id uuid PK`, `legalEntityId uuid FK → legal_entities ON DELETE CASCADE`, `number varchar(50)`, `date date`, `status varchar(10) CHECK IN ('DRAFT','SIGNED') DEFAULT 'DRAFT'`, `documentKey varchar(300)`, `documentSha256 varchar(64)`, `customerSignatureKey varchar(300) NULL`, `vendorSignatureKey varchar(300) NULL`, `customerSignerName varchar(300) DEFAULT ''`, `customerSignerIssuer varchar(500) DEFAULT ''`, `customerKepLevel varchar(10) NULL`, `vendorSignerName`, `vendorSignerIssuer`, `vendorKepLevel` (same types), `createdById uuid NULL`, `signedAt timestamptz NULL`, `createdAt timestamptz DEFAULT now()`; unique `(legalEntityId, number)`.
- `legal_entities."contractBasis" varchar(10) NOT NULL DEFAULT 'OFFER' CHECK IN ('OFFER','CONTRACT')`; type `ContractBasis = 'OFFER' | 'CONTRACT'`.
- `OfferGateService.accepted`: cached row gains `contract: boolean`; `contract` → `true`. `OfferService.status.required` is false when `contractBasis === 'CONTRACT'`.

- [ ] **Step 1: Failing tests:** `an entity on a signed service contract passes the gate without the offer`; `status.required is false for CONTRACT basis`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**; migration up/down/up locally. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(db): service contracts; a legal entity works on the offer or on a signed contract`.

### Task C2: Upload, verify both signatures, queue the letter

**Files:**
- Create: `backend/src/subscriptions/service-contract.service.ts`, `backend/src/subscriptions/head-signer.service.ts`, `backend/src/subscriptions/service-contract.dto.ts`
- Modify: `offer.service.ts` (use `HeadSignerService`), `vendor-billing.controller.ts`, `contract-mail.service.ts` (CONTRACT source), `subscriptions.constants.ts` (`SERVICE_CONTRACT_MAX_BYTES = 10 * 1024 * 1024`)
- Test: `backend/src/subscriptions/service-contract.service.spec.ts`, `head-signer.service.spec.ts`

**Interfaces:**
- `HeadSignerService.assertHead(entity: Pick<LegalEntity, 'edrpou' | 'headName'>, signer: KepSigner, what: 'Оферту' | 'Договір'): Promise<void>` — moved unchanged from `OfferService.assertHead` (message ends `{what} підписує керівник своїм КЕП.`).
- `ServiceContractService`:
  - `create(dto: { legalEntityId: string; number: string; date: string }, file: { buffer: Buffer; originalname: string } | undefined, by: AuthUser): Promise<ServiceContractView>` — no file / not `%PDF-` → 400 «Договір приймаємо лише у PDF»; `uploads.assertSafe(buffer, name, 'proof', { user })`; `put('contracts/{entity}/{id}.pdf', PDF_MIME)`; DRAFT; audit `CREATE`.
  - `addSignature(id: string, party: 'customer' | 'vendor', file, by): Promise<ServiceContractView>` — not DRAFT or the party already set → 409; `assertSafe(…, 'signature')`; `kep.verify(stored pdf, sig)` (error → 400 with its message); customer → `HeadSignerService.assertHead(entity, signer, 'Договір')`; vendor → `assertVendorSigner(seller, signer)` (seller from `BillingSettings.seller`: no `signerName` → 400 «У реквізитах постачальника не вказано підписанта»; `signer.edrpou` set and ≠ `seller.code` → 400; `!matchesSignatureName(signer.fullName, seller.signerName)` → 400); `put('contracts/{entity}/{id}.{party}.p7s', der)`; conditional update `{ id, [party]SignatureKey: IsNull() }`. When both keys are set: one transaction — `status = 'SIGNED'`, `signedAt`, `LegalEntity.contractBasis = 'CONTRACT'`, audit `CONTRACT_SIGNED`, `contractMail.enqueue('CONTRACT', id, m)`; after commit `gate.forget(entity)` + `void deliverSoon(letterId)`.
  - `list(): Promise<ServiceContractView[]>` (`ServiceContractView` = id, legalEntityId, entityName, edrpou, number, date, status, customerSignerName, vendorSignerName, signedAt).
- Routes (vendor role, as the rest of `VendorBillingController`): `GET billing/service-contracts`; `POST billing/service-contracts` (`FileInterceptor('file', { limits: { fileSize: SERVICE_CONTRACT_MAX_BYTES, files: 1 } })` + DTO fields); `POST billing/service-contracts/:id/signatures/:party` (`ParseEnumPipe` for `customer|vendor`).
- CONTRACT source in `ContractMailService.source`: SIGNED row; `signerName` = `customer / vendor` names joined by « · »; `signatureKeys = [customerSignatureKey, vendorSignatureKey]`; `label = number`.

- [ ] **Step 1: Failing tests:**
  - `a non-PDF upload is refused` (`'PK\x03\x04'` docx bytes) and nothing is stored.
  - `a .p7s of another document is refused` (verify mock throws for any buffer other than the stored PDF).
  - `a customer signature by someone other than the head is refused`.
  - `a vendor signature by someone other than the seller's signer is refused`.
  - `only the second valid signature queues the mail` — after customer: DRAFT, 0 outbox rows; after vendor: SIGNED, `contractBasis = 'CONTRACT'`, one `CONTRACT` row.
  - `CONTRACT attachments are the PDF and both .p7s byte for byte` with names `dohovir-…pdf`, `…-zamovnyk.p7s`, `…-vykonavets.p7s`; subject `Договір про надання послуг № 12/2026: …`.
  - `the same party twice → 409`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm --prefix backend test -- service-contract head-signer offer.service contract-mail` → PASS.
- [ ] **Step 5: Commit** `feat(contracts): the bilateral service contract — PDF, both KEP signatures, mailed to the vendor`.

### Task C3: Vendor page «Додати договір»

**Files:**
- Create: `frontend/src/app/pages/vendor/service-contracts/service-contract-form.component.ts|.html|.spec.ts`
- Modify: `frontend/src/app/pages/vendor/vendor.routes.ts` (`contracts/new`), `vendor-billing.service.ts`, frontend shared interfaces, `vendor-subscriptions.component.html` (button «Додати договір» in the «Договори» section header; DRAFT contracts listed with «Продовжити»)

**Interfaces:**
- Service: `serviceContracts()`, `createServiceContract(form: FormData)`, `addContractSignature(id: string, party: 'customer' | 'vendor', file: File)`.
- Page: step 1 — entity (select from the entities already in the view), number, date, PDF (`accept=".pdf,application/pdf"`); step 2 — the customer's `.p7s`; step 3 — the vendor's `.p7s`; after each upload the server's verdict (signer name or the error text from `apiErrorMessage`). `?id=` resumes a DRAFT.

- [ ] **Step 1: Failing tests:** `uploads the PDF then shows the signature steps`; `shows the refusal message of a wrong .p7s`; `after the vendor signature shows «Договір підписано обома сторонами» and a link back`.
- [ ] **Step 2: Run** `npm --prefix frontend run test:ci` → FAIL. **Step 3: Implement** with the existing `@mr/ui` buttons/inputs and `card` / `table-base` classes of the vendor pages. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(vendor): «Додати договір» — upload the signed service contract`.

### Task C4: Final verification

- [ ] **Step 1:** `npm run check:backend && npm --prefix backend run format:check && npm run check:frontend` → green.
- [ ] **Step 2:** Local DB: `migration:revert` ×3 then `migration:run` → succeed.
- [ ] **Step 3:** `e2e:signup` twice → all pass.
- [ ] **Step 4:** Manual check per spec §5 (fictitious address in «Пошта для підписаних договорів»; without SMTP two rows «не надіслано — пошту не налаштовано»; with Mailpit at `smtp://localhost:1025` if installed — «Надіслати ще раз» delivers both letters, `.p7s` verifies with `dev:sign`'s verifier). Report what could not be checked.
- [ ] **Step 5:** `git status` — no `.dev-kep/`, `.env`, storage files or test output staged; `grep -rn "pavittechsolutions\|@gmail" backend/src frontend/src` → nothing new.
