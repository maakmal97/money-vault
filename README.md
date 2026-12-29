# Money Vault

A personal finance vault: accounts, cards, loans, statements and what they add up to, sealed on the device before anything is sent.
It runs as one Cloudflare Worker with D1 and two R2 buckets, behind Cloudflare Access. Current facts are in `MEMORY.md`, the rules
in `CLAUDE.md`.

## How it is kept

- **Sealed on the device.** The page makes one random key. Every record, statement and file is encrypted under it with
  AES-256-GCM before it leaves, and Cloudflare holds only that: ids, sizes, dates and ciphertext.
- **Three ways in**, each holding its own sealed copy of the key: six words (PBKDF2-SHA256, 600,000 rounds), a paper key of
  256 bits, and a passkey (Face ID, a fingerprint) through WebAuthn's PRF. Lose all three and nobody can open it.
- **Two locks before it.** Cloudflare Access signs in one address for 24 hours, and the Worker checks that pass itself on
  every request, the page's own files included.
- **It locks** after five minutes without a touch, and once it has been left for a minute. A phone may stop a page it has put
  away, so that second lock can fall on the way back in: the screen is blank from the moment it is left either way. Numbers are hidden until tapped. Nothing it
  holds is kept on the device: only which vault, and how new its index was, so an old copy served as new is noticed; and, while
  a tab lives, which build it was last told of, so a page left open reloads once for a new one. The build refuses the plain spellings of any other use of either store.
- **Copies.** A replaced or deleted record is kept 30 days. Each night a sealed copy of every record goes to two
  R2 buckets in different parts of the world, kept 35 days, and each new statement file goes to the second bucket as well. Settings
  saves a full backup to the phone: one sealed file (`.vault`) with every record and every statement's file. Any of them can be brought
  back, into an empty store or, from the lock screen, over the vault that stands. The restore drills, one with the tables and both
  buckets emptied, are `test/backup.test.mjs`, `test/store.test.mjs` and `test/e2e.mjs`.

## What it does not do, and what to know

- **No CVV and no PIN.** There is no field for them.
- **A pack** (`.pack`, Settings, "Bring in a pack") is one file of records and statement PDFs gathered elsewhere, such as from mail by an
  assistant. It is not sealed, so it is deleted once used. Each record is built again from the fields the vault knows (`pack.js`), shown with
  where it came from, and sealed in one write; one already here (the same number, or the same name, bank and currency) has its blanks filled and nothing changed. Its statements open one at a
  time in the statement's own form. How it is laid out: the head of `src/app/pack.js`.
- **Statements are read from a PDF or a CSV, on the device, or typed.** The PDF is opened by Mozilla's pdf.js, carried whole from npm and
  served from this address; `layout.js` works out the lines from where the words stand. They are shown one by one, held against the
  statement's own opening and closing figures and its running balance, and saved only once the person says they are right. What the file does not
  say (a year, a column's name, which way a line went, which of two accounts) is asked and never guessed. A year is the statement's own only
  where the words beside it say so; where the lines have none, the year taken is shown over them and can be changed. A scan has no words in it and is
  only kept. A PDF's own password is used once and not kept (one of a pack's is held in memory and tried on the pack's others until the lock). Statements sit under the vault's own key, so they open on any device the
  vault opens on.
- Changing a way in does not change the vault's own key. A copy, nightly or saved, still opens with the words, paper key or
  passkey of its day; and someone holding both an old copy and its old words could read what the store holds now, if they
  could also get at the store. If words and a copy are ever both lost to someone else, make a new vault.
- The nightly copies hold records; files have their second copy beside them. Both buckets are in the one Cloudflare account, so a full
  backup kept elsewhere is what answers for the account itself. A file no record names goes from both buckets after 36 days.
- A password manager that gives no PRF secret can still be used, if the person says so when adding
  it: the secret is then the passkey's own user id, 64 random bytes. Whoever can use that app's passkeys, and passes Access,
  opens the vault, on every device the app is on. The page and the store never keep that id.
- A passkey's label (the kind of device) is stored in the clear, as are how many records there are, their sizes and their times. What
  kind each one is is sealed.
- A whole vault goes back in one write of 24 MB at most, which is decades of statements.
- The page itself comes from the Worker: whoever can deploy to it could serve a page that reads what is typed. That is
  inherent to a web app; the account's own sign-in guards it.

## Files

| Path | What |
|---|---|
| `src/worker.js` | The Worker: who is asking, then the store |
| `src/app/` | The page. `crypto.js` seals, `store.js` syncs, `model.js` does the sums, `csv.js` reads a bank's CSV, `pdf.js` and `layout.js` its PDF, `backup.js` is the backup's one file, `pack.js` and `bring.js` take in a pack |
| `src/app/ambient.*`, `icons.svg`, the block in `app.css` | Ambient, carried. Pulled by `tools/designsync.mjs`, locked in `tools/ambient.lock.json` |
| `src/app/*.png` | The icons, written by `tools/icons.mjs` from Ambient's one recipe for every app; never drawn here |
| `public/` | Build output, committed. `pdfengine.js` and `pdfworker.js` are pdf.js as npm gives it, held by `package-lock.json` |
| `test/fixtures/` | A vault sealed by 1.1.1, never made again, and invented statement PDFs (`make_pdfs.py` draws them) |
| `migrations/` | The D1 tables |

## Working on it

```
npm ci
npm run build     # src/app to public/
npm test          # the build is level, then the unit and Worker tests
npm run e2e       # the whole app in Chrome, invented data, shots in test/shots
npm run webkit    # the main road again in WebKit (apt: webkit2gtk-driver, xvfb)
```

## Deploying

The Cloudflare Access application for the whole address comes first (`CLAUDE.md`, rule 5). Who may come in is three Worker secrets, so
that no file holds them:

| Secret | What |
|---|---|
| `VAULT_TEAM` | The Access team's name, the part before `.cloudflareaccess.com` |
| `VAULT_AUD` | The Access application's audience tag |
| `VAULT_OWNER` | The one email address let in |

Each is set with `npx wrangler secret put <name>`, or in the dashboard, before this code is deployed. `wrangler.jsonc` lists them as
required, so a deploy stops where one is not set, and the Worker refuses every request while one is missing or empty.

From a clean `main`: `npm run deploy`, alone and with no flag, which tests, then runs wrangler. A new migration is applied first:
`npx wrangler d1 migrations apply qr_vault --remote`.

CI never deploys: it runs the unit tests on every pull request and on `main`, and the browsers on a pull request that
changes more than notes; run by hand (`workflow_dispatch`) it runs them all, and the real Safari on a Mac. An open, locked page takes a new build the
next time it is brought to the front.

Never check out, build or run another person's pull request on a machine or in a session that holds the Cloudflare credential: read it
on GitHub, where its checks run with no secret.

## Licences

No licence is given for this repository's own code: all rights reserved. `public/pdfengine.js` and `public/pdfworker.js` are Mozilla's pdf.js,
under the Apache License 2.0, whose text is `licences/pdfjs-dist.txt`.
