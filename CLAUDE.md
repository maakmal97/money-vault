# Money Vault: how to work here

Read `MEMORY.md` before the first action.

## Hard rules

1. **Nothing readable reaches the cloud.** The Worker takes ciphertext only and never gains a key, a passphrase or a figure.
   No log line carries a request's body.
2. **Claude never reads what the vault holds** unless he says so in that session. Never ask him for a way in, never take a
   copy of the vault opened. Every test, shot and example uses invented names and figures.
3. **No CVV and no PIN**, in no field and no note.
4. **The Worker's name never changes** (`wrangler.jsonc`): the passkeys belong to its address.
5. **The Access application comes before a deploy**, covers the whole address, and holds no service token. Preview addresses
   stay off. The Worker checks the pass itself on every request and fails closed.
6. **A change to a sealed format keeps opening the old one.** `crypto.js` names its version in what it seals; a vault made
   today must open in ten years. A migration only adds. `test/fixtures/vault-1.1.1.json` is such a vault: never made again, always opened.
   A backup (`backup.js`) is a sealed format too.
7. **Nothing inline, nothing from another origin, no markup from a string.** `tools/build.mjs` refuses it and the policy
   would. Only `store.js` touches `localStorage`, for the newest index number. The one carried library is pdf.js, from npm to the byte.
8. **The look is Ambient**, pulled (`AMBIENT_DS=<a clean main> node tools/designsync.mjs --pull`). `app.css` after the block
   is layout in tokens and names no colour. A part Ambient lacks is added there first. So is the icon: `tools/icons.mjs` asks Ambient for it.
9. British English, no em or en dash, amounts with the code first (`MYR 1,234.50`).
10. **This repository is public**, so no personal detail, bank, device or deploy record is ever written in it: not in a file,
    a commit message or a pull request. The private record is kept elsewhere.
    Another person's pull request is read on GitHub and never checked out, built or run in a session that holds the Cloudflare credential.

## The loop

Edit `src/`, `npm run build`, `npm test`, `npm run e2e`, `npm run webkit`, read the shots that changed. Raise the version in `package.json` with
a change he can see (`minor` new, `major` a new way of working, `patch` a repair): the screen's number is that one. Then a
branch, a pull request, green checks, merge, and deploy from `main` (`README.md`, Deploying). A green `main` level with
GitHub is deployed without a further ask, its upload steps included; a migration asks first, and another person's pull request
is not covered. Never hand the owner a command: run it in the session.

A check is trusted once it has been seen to fail: break the line it guards, watch it go red, put it back.

**A figure out of a PDF is never guessed**: `layout.js` proves it, asks him, or leaves it out and says so, and nothing read from a PDF is saved
before he has said it is right.
