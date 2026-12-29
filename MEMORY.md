# Money Vault: current facts

## The app

- The version is `package.json`'s; the screen shows that number. The build names every file the page loads with its build id,
  because a browser may otherwise run an old file under a new page.
- One Worker (`src/worker.js`), one D1 database, two R2 buckets (`FILES`, and `SECOND` in another part of the world), one nightly
  cron at 18:17 UTC. The Worker, database and bucket names are in `wrangler.jsonc`.
- Who may come in: the Worker secrets `VAULT_TEAM`, `VAULT_AUD` and `VAULT_OWNER` (`README.md`, Deploying).
- Ambient's version: `tools/ambient.lock.json`.

## Formats kept (CLAUDE.md, rule 6)

- Seals: AES-256-GCM, format 1 (`src/app/crypto.js`, `FORMAT`); the passphrase is PBKDF2-HMAC-SHA-256, 600,000 rounds at least and
  5,000,000 at most; HKDF derives the records', index's and files' keys.
- The keys document `v: 1`, and the sealed copy `{app: "qr-vault", v: 1}` that the page opens and each night's copy holds.
- The backup file (`.vault`, magic `QVB1`, `v: 1`, `src/app/backup.js`). A copy of the records alone still opens.
- The pack (`.pack`, magic `QVP1`, `v: 1`, `src/app/pack.js`).
- `test/fixtures/vault-1.1.1.json`: never made again, always opened.
- D1: `migrations/0001_vault.sql` and `0002_second.sql`. A migration only adds.

## What to know

- Statements: the PDF is read on the device by pdf.js (the legacy build) and confirmed line by line. The reader is tried on the
  invented PDFs in `test/fixtures/pdf`; a layout it cannot read is to be expected, and it says so.
- A passkey that gives no PRF secret may hold the key in its user id, only where the person says so.
- Safari reports a refused style from inside its own select: it is the browser's own and harmless.
- No driver can press a real biometric: the suite uses Chrome's virtual authenticator.
- A loan whose terms are not known is `method: "owed"`, kept by dated figures as a card is.
- Not built: a Business section fed from another app by a service binding.

## How the tests run

- `npm run build`: `src/app` to `public/`, which is committed.
- `npm test`: the build is level, then `node --test` over `test/*.test.mjs`, the Worker in Miniflare with a stand-in for Access.
- `npm run e2e`: the whole app in Chromium or Chrome, invented data, shots in `test/shots` (not kept).
- `npm run webkit`: the main road again in WebKit (apt: `webkit2gtk-driver`, `xvfb`); `DRIVER=safaridriver` on a Mac.
- `npm run check`: build, test and e2e. `npm run dev`: a local vault with invented data only.
- `wrangler dev` and the tests hold their own local store; nothing local reaches the live one.
- A checkout of `ambient-ds` beside this one is compared with the lock. To hold the build to the lock alone, as on GitHub, set
  `AMBIENT_DS` to a path that does not exist.
