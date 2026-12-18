# Військовий облік — every KEP-signed document goes to the vendor's mailbox

Repository: `military-registry`. Builds on PR #27 (`oblik-signed-offer-mail.md`): signed **offers** already go to
the vendor through `ContractMailService` + the `contract_mail_outbox` table. The recipients are
`BillingSettings.contractsEmails`, or the e-mails of the active vendor users when that field is empty.
This task makes the same mailbox receive **all three** signed documents:

| Document | Where it is signed | Today |
|---|---|---|
| Sign-up statement («Заява про реєстрацію юридичної особи») | `SignupService.sign` → `keepProof` (`signups/<id>/statement.txt` + `.p7s`, PDF after §0) | not mailed |
| Offer acceptance («Заява про прийняття (акцепт) оферти») | `OfferService.sign` | mailed (PR #27) |
| Service contract (bilateral «Договір про надання послуг», signed by both parties) | not in the system yet | — |

The recipient is the director of PAV IT. **Do not hard-code any address.** It is set in
«Налаштування оплати» → «Пошта для підписаних договорів» (`contractsEmails`). Production also needs `SMTP_URL`
and `MAIL_FROM` (noreply@pavittechsolutions.com, see `oblik-gcp-cost-migration.md` § 3a).

## Ground rules (unchanged from PR #27)

- Attachments are the stored bytes exactly as signed: the document + its `.p7s`, read from the storage.
  Never rebuild them from database text.
- Letter body: the type of document, the legal entity's short name and code, signer name and KEP level, signed-at
  (Kyiv time), the document id. **No** comments, descriptions, checklists or employee data.
- Outbox semantics: the signing only queues a row in the same transaction. Sending is attempted right after the
  commit and again by the daily job. A row becomes `SENT` only when SMTP accepted the letter.
  `CONTRACT_MAIL_MAX_ATTEMPTS` still applies.
- Logs: ids and statuses only.
- A failed or slow mail never fails or delays the signing for the user.

## 0. All three documents are PDF (do this first)

Today the sign-up statement and the offer acceptance are plain text:

- `zayava-reiestratsiia-<code>.txt` (`signup.constants.ts`);
- `oferta-<code>-<version>.txt` (`offer.service.ts:97`);
- storage keys `….txt` / `….txt.p7s`;
- the mail text says «(.txt)».

There is no PDF library in `backend/package.json`. This section replaces the open task
`oblik-kep-documents-pdf.md` if it has not been done yet.

**Generation**

- Add one PDF library (`pdf-lib` or `pdfkit`) and an embedded font with full Cyrillic. Use Noto Serif / Noto Sans,
  or DejaVu, both under the OFL; put the `.ttf` in `backend/assets/fonts/` with its licence file.
- `backend/src/documents/utils/pdf-document.utils.ts`:
  - signature: `renderPdf(doc: { title: string; blocks: PdfBlock[] }, meta: { createdAt: Date; id: string }): Promise<Buffer>`;
  - layout: A4, margins 20 mm, body 11 pt, headings bold, line spacing about 1.3;
  - footer on every page: «Документ № {id} · сторінка N з M»;
  - signature block at the end: the Замовник, the head, «Підписано КЕП».
- **Deterministic bytes:** CreationDate and ModDate are set to `meta.createdAt`. The file ID / trailer ID comes from
  the document id, not random. There is no Producer timestamp. Rendering the same input twice must give equal bytes
  (unit test).
- The text is unchanged: `buildStatement` and `buildOfferDocument` keep producing the content, now as blocks. The
  offer PDF holds the full offer (edition `TERMS_VERSION`) and then the acceptance statement, as one document.

**Sign exactly what was given**

- At «Сформувати заяву» / «Сформувати документ»:
  1. render the PDF once;
  2. store the bytes in the storage (`signups/<id>/statement.pdf`, `offers/<entity>/<id>.pdf`);
  3. save `documentKey` and `documentSha256` on the row.

  The text column may stay for search and audit, but it is **never** used to re-render.
- The download returns these stored bytes (`content` base64, `fileName` `….pdf`, `application/pdf`).
  Verification (`kep.verify(document, signature)`) reads the same stored bytes.
- Frontend: save the download from the base64 as a binary `Blob` of `Uint8Array`, type `application/pdf`. Never go
  through `atob` → string → text Blob, which changes the bytes and breaks the hash.
  - Show the expected file name and «Підпишіть саме цей файл».
  - Do not create a new document when the page is reloaded: re-use the open, unsigned one while it is valid.

  This also covers the «Підпис зроблено під інший документ (хеш не збігається)» error the user hit on the offer
  page. Check which of these caused it and add a test for it.

**Storage, mail, compatibility**

- Proof files: `statement.pdf` + `statement.pdf.p7s`, `<id>.pdf` + `<id>.pdf.p7s`.
- Mail attachments: `.pdf` + `.pdf.p7s`. The letter text says «(.pdf)». `contractFileNames` returns `.pdf` names.
- Old rows signed as `.txt` stay valid as they are. The file names follow the stored key's extension, so old
  documents are still mailed and downloaded as `.txt`. No migration of signed files.
- The service contract (§3) is accepted **only** as PDF. Check the magic bytes `%PDF-`; reject anything else.

**Tests for §0**

- Deterministic render: equal bytes for equal input.
- The PDF contains the entity name, the code, the edition and the document id (extract the text in the test).
- A signature of the downloaded bytes verifies.
- A signature of a re-rendered or edited PDF is refused.
- `e2e:signup`: both downloaded files start with `%PDF-` and sign/verify end to end.

## 1. Generalise the outbox

Migration on `contract_mail_outbox`:

- add `kind varchar(16) NOT NULL DEFAULT 'OFFER'` — `OFFER | SIGNUP | CONTRACT`;
- rename `signatureId` → `sourceId` (uuid). It is the offer signature id, the sign-up request id or the service
  contract id, depending on `kind`;
- unique index `(kind, sourceId)` in place of the old one on the signature, so a document is queued once.

Existing rows keep `kind = 'OFFER'`. Write the down migration too.

`ContractMailService`:

- `enqueue(kind, sourceId, manager?)`. The offer flow calls it with `'OFFER'`.
- `attachments(row)` switches on `kind` and reads the files from storage:
  - `OFFER` — as today;
  - `SIGNUP` — `signups/<id>/statement.pdf` and `statement.pdf.p7s` (`.txt` for old rows), from
    `SignupRequest.signatureKey`;
  - `CONTRACT` — the files of section 3.
- Subject lines (constants):
  - `Заява про реєстрацію: {short name}, ЄДРПОУ {code}`;
  - `Акцепт оферти: …` (as today);
  - `Договір про надання послуг № {number}: …`.
- File names via `contractFileNames`, one per kind, ASCII-safe as today.

## 2. Sign-up statements

In `SignupService.approve`, queue `'SIGNUP'` for the request in the transaction that saves the entity. Then
trigger the send after the commit, the way `OfferService.sign` does.

Refused sign-ups are **not** mailed. They already alert the admins (`alertAdmins`) and must not carry a stranger's
signed file to the vendor.

Vendor UI: in «Договори» (`vendor-billing` → `GET /billing/contracts`), list the sign-up statements next to the offers
with a «Тип» column, the mail status, and «Надіслати ще раз» (`POST /billing/contracts/:kind/:id/resend`). Keep the
old route working for offers, or update the frontend call in the same PR.

## 3. The service contract (bilateral)

The text is in «Договір про надання послуг Військовий облік.docx» (a draft for the lawyer). The system only needs
to **store and mail** a contract that both parties have signed. Drafting it in the app is out of scope.

- New entity `ServiceContract`: `id`, `legalEntityId`, `number`, `date`, `status (DRAFT | SIGNED)`,
  `documentKey`, `customerSignatureKey`, `vendorSignatureKey`, the signer fields from the KEP check, `createdAt`.
- Vendor page («Договори» → «Додати договір»):
  1. upload the final PDF of the contract;
  2. upload the customer's `.p7s` — verify it with `KepVerifierService.verify(document, signature)` against that
     PDF; the signer must be the entity's head (`samePerson`, as in the offer);
  3. upload the vendor's `.p7s` (the PAV IT director), verified the same way against the same PDF.
- When both signatures are valid, the status becomes `SIGNED` and a `'CONTRACT'` row is queued. The attachments are
  the PDF plus both `.p7s` files.
- A contract with a valid acceptance of the offer is not required for Enterprise clients. Record which one
  applies on the entity:
  - `contractBasis: 'OFFER' | 'CONTRACT'`;
  - the offer gate lets a legal entity work when it has a `SIGNED` service contract.

  If this is too much for one PR, do §1–§2 first and §3 as a second PR.

## 4. Tests

- Unit: `enqueue` is idempotent per `(kind, sourceId)`; attachments for each kind come from storage byte for byte;
  the body contains none of the forbidden texts; a mail failure leaves the row `FAILED` with a short error and does
  not throw into the signing.
- Sign-up: approved → one `SIGNUP` row; refused → none.
- Contract:
  - a wrong `.p7s` (another document) is refused;
  - a customer signature by someone other than the head is refused;
  - only the second valid signature queues the mail.
- `npm run e2e:signup` (local): after the happy path, the outbox has `SIGNUP` + `OFFER` rows for the entity. Without
  SMTP their status is the one designed for «mail not configured».

## 5. Local check by hand

1. «Налаштування оплати» → «Пошта для підписаних договорів»: put a fictitious address.
2. Without `SMTP_URL`, a registration and an offer signature must leave two outbox rows. The «Договори» page shows
   both with the status «не надіслано — пошту не налаштовано».
3. With a test SMTP (e.g. a local MailHog/Mailpit at `smtp://localhost:1025`, if installed), «Надіслати ще раз»
   delivers both letters with the right attachments. Check that the `.p7s` verifies against its document.

## 6. Done when

- The statement, the offer and the contract are downloaded, signed, stored and mailed as **PDF**. Old `.txt`
  signatures still open and resend.

- `npm run check:backend` and `npm run check:frontend` are green, and the migration runs up and down on a local DB.
- `docs/DEPLOYMENT.md` (mail section) says which documents go to `contractsEmails`.
- No address is hard-coded, and no secret or test key is committed.
