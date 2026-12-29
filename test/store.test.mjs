/* The page's own store against the real Worker: two devices, a server that lies, and the restore drill. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, wipe } from "./kit.mjs";
import * as C from "../src/app/crypto.js";

const B = "https://vault.example", WORDS = "alpha bravo charlie delta echo foxtrot", PAPER = C.random(32);
let w, tamper = null, sent = [], after_ = null;   /* after_: what happens between the store's answer and the page */
/* one store a device: the module is loaded again under another address, with a memory of its own for what the browser keeps */
async function device(name) {
  const kept = new Map();
  const S = await import("../src/app/store.js?" + name);
  const use = async (f) => {
    globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
    try { return await f(S); } finally { delete globalThis.localStorage; }
  };
  return { S, use, kept, open: (secret = WORDS, kind = "pass") => use(async () => { await S.fetchSealed(); const raw = await S.rawKey(kind, secret); assert.ok(raw, "it opens"); await S.unlock(raw); raw.fill(0); }) };
}
const code = async (p) => { try { await p; } catch (e) { return e.code || String(e); } return "none"; };
before(async () => {
  w = await start();
  globalThis.fetch = async (path, o = {}) => {
    if (o.body) sent.push(typeof o.body === "string" ? o.body : Buffer.from(o.body).toString("latin1"));
    const r = await w.mf.dispatchFetch(B + path, { method: o.method || "GET", body: o.body, redirect: "manual", headers: { "cf-access-jwt-assertion": w.token, origin: B, "sec-fetch-site": "same-origin", ...(o.headers || {}) } });
    if (after_) await after_(path, r, o);
    if (tamper && !o.body) { const t = tamper(path, await r.clone().text()); if (t !== undefined) return new Response(t, { status: 200 }); }
    return new Response(await r.arrayBuffer(), { status: r.status });
  };
});
after(() => w.mf.dispose());

let a, b, card, first;
test("a vault made on one device opens on another, by the words and by the paper", async () => {
  a = await device("a"); b = await device("b");
  await a.use(async (S) => { assert.equal(await S.fetchSealed(), false); await S.create(WORDS, PAPER); assert.ok(S.isOpen()); });
  await a.use(async (S) => { [card] = await S.save({ puts: [{ kind: "card", data: { name: "Quokka Platinum", number: "5555444433332222" } }] }); });
  await b.open(WORDS.toUpperCase());
  assert.equal(b.S.get(card).data.number, "5555444433332222");
  b.S.lock(); assert.equal(b.S.isOpen(), false); assert.equal(b.S.all("card").length, 0);
  await b.open(PAPER, "paper");
  await b.use(async (S) => { await S.fetchSealed(); assert.equal(await S.rawKey("pass", "wrong words"), null); });
});
test("nothing that left the page can be read", async () => {
  await a.use(async (S) => { await S.save({ puts: [{ kind: "account", data: { name: "Wallaby Bank", number: "900800700", points: [{ date: "2026-12-01", cents: 7654321 }] } }] }); });
  const all = sent.join("\n") + JSON.stringify((await w.db.prepare("SELECT * FROM rec").all()).results) + JSON.stringify((await w.db.prepare("SELECT * FROM idx").all()).results) + JSON.stringify((await w.db.prepare("SELECT * FROM keys").all()).results);
  for (const s of ["Quokka", "5555444433332222", "Wallaby", "900800700", "7654321", "alpha", "foxtrot", Buffer.from(PAPER).toString("base64"), '"card"', '"account"']) assert.ok(!all.includes(s), s);
  assert.ok(all.length > 2000);
});
test("two devices: another's record is kept, the same record is a clash and nothing is lost", async () => {
  await b.open();
  const [x] = await a.use((S) => S.save({ puts: [{ kind: "account", data: { name: "From a" } }] }));
  const [y] = await b.use((S) => S.save({ puts: [{ kind: "account", data: { name: "From b" } }] }));
  assert.equal(b.S.get(x).data.name, "From a"); assert.equal(b.S.get(y).data.name, "From b");
  assert.equal(await a.use((S) => S.refresh()), true);
  assert.equal(a.S.get(y).data.name, "From b");
  assert.equal(await a.use((S) => S.refresh()), false);
  await a.use((S) => S.save({ puts: [{ id: x, kind: "account", data: { name: "a again" } }] }));
  assert.equal(await code(b.use((S) => S.save({ puts: [{ id: x, kind: "account", data: { name: "b over it" } }] }))), "clash");
  assert.equal(b.S.get(x).data.name, "a again", "and b now shows what stands");
  await b.use((S) => S.save({ puts: [{ id: x, kind: "account", data: { name: "b on purpose" } }] }));
  await a.use((S) => S.refresh());
  assert.equal(a.S.get(x).data.name, "b on purpose");
  /* a form saves under an id of its own, so one sent twice is one record */
  const id = C.newId();
  await a.use((S) => S.save({ puts: [{ id, kind: "loan", data: { name: "once" } }] }));
  const c = await device("c"); await c.open();
  await a.use((S) => S.save({ dels: [y] }));
  assert.equal(await code(c.use((S) => S.save({ puts: [{ id: y, kind: "account", data: { name: "edited after it went" } }] }))), "clash");
  assert.equal(a.S.all("loan").length, 1);
});
test("saves asked for at once land one after another", async () => {
  await a.use((S) => Promise.all([1, 2, 3, 4].map((n) => S.save({ puts: [{ kind: "note", data: { n } }] }))));
  assert.equal(a.S.all("note").length, 4);
  await a.use((S) => S.save({ dels: S.all("note").map((r) => r.id) }));
});
test("a server that lies is caught", async () => {
  first = await (await fetch("/api/vault")).text();
  await a.use((S) => S.save({ puts: [{ id: card, kind: "card", data: { name: "Quokka Platinum", number: "5555444433332222", note: "newer" } }] }));
  const now = JSON.parse(await (await fetch("/api/vault")).text()), d = await device("d");
  const lie = (f) => { const o = JSON.parse(JSON.stringify(now)); f(o); tamper = (p) => (p === "/api/vault" ? JSON.stringify(o) : undefined); };
  const says = async () => { try { return await code(d.open()); } finally { tamper = null; d.S.lock(); } };
  lie((o) => o.recs.pop()); assert.equal(await says(), "tampered", "a record left out");
  lie((o) => { const old = JSON.parse(first).recs.find((r) => r.id === card); o.recs = o.recs.map((r) => (r.id === card ? old : r)); }); assert.equal(await says(), "tampered", "an older version of one record");
  lie((o) => { const [x, y] = o.recs; [x.ct, y.ct] = [y.ct, x.ct]; }); assert.equal(await says(), "tampered", "two records changed about");
  lie((o) => { o.keys = JSON.parse(first).keys.replace('"kv":1', '"kv":2'); }); assert.equal(await says(), "tampered", "another keys document");
  lie((o) => { o.n = 1; }); assert.equal(await says(), "tampered");
  lie((o) => { o.idx = JSON.parse(first).idx; }); assert.equal(await says(), "tampered", "an older index over newer records");
  assert.equal(await says(), "none", "and the true one opens");
  /* the whole vault as it was: every seal is good, so only what this device has seen gives it away */
  tamper = (p) => (p === "/api/vault" ? first : undefined);
  await a.open(); assert.ok(a.S.stale(), "a device that has seen newer says so"); a.S.lock();
  assert.equal(await code(d.open()), "none"); assert.ok(d.S.stale());
  await d.use((S) => S.acceptStale()); assert.equal(d.S.stale(), null);
  tamper = null;
  await a.open(); assert.equal(a.S.stale(), null);
  /* while it is open, the vault going back is refused outright */
  tamper = (p) => (p === "/api/vault" ? first : undefined);
  assert.equal(await code(a.use((S) => S.refresh())), "tampered"); tamper = null;
});
test("the ways in: a new passphrase shuts the old one out, a passkey comes and goes, the last two never do", async () => {
  await a.open();
  const raw = await a.use((S) => S.rawKey("pass", WORDS)), prf = C.random(32);
  await a.use((S) => S.setWay(raw, "passkey", prf, { cred: "cred-1", salt: C.b64e(C.random(32)), label: "A phone" }));
  await a.use((S) => S.setWay(raw, "pass", "golf hotel india juliett kilo lima"));
  b.S.lock();
  await b.use(async (S) => { await S.fetchSealed(); assert.equal(await S.rawKey("pass", WORDS), null, "the old words"); assert.ok(await S.rawKey("pass", "golf hotel india juliett kilo lima")); });
  await b.open(prf, "passkey");
  const [k] = b.S.ways("passkey");
  await b.use((S) => S.dropWay(k.id));
  assert.equal(b.S.ways("passkey").length, 0);
  await b.use((S) => S.dropWay(S.ways("pass")[0].id));
  assert.equal(b.S.ways().length, 2, "the passphrase and the paper key are changed, never dropped");
  await a.use((S) => S.refresh());
  await a.use((S) => S.setWay(raw, "pass", WORDS));
});
test("thirty days of history: what was changed or deleted comes back", async () => {
  await a.use((S) => S.save({ dels: [card] }));
  assert.equal(a.S.get(card), null);
  let h = await a.use((S) => S.history());
  const gone = h.find((r) => r.id === card && r.data.note === "newer");
  assert.ok(gone && gone.gone);
  await a.use((S) => S.putBack(gone));
  assert.equal(a.S.get(card).data.note, "newer");
  h = await a.use((S) => S.history());
  await a.use((S) => S.putBack(h.find((r) => r.id === card && !r.data.note)));
  assert.equal(a.S.get(card).data.note, undefined);
  await b.open(); assert.equal(b.S.get(card).data.number, "5555444433332222");
});
test("an earlier version of a deleted record comes back, not only the last", async () => {
  const [id] = await a.use((S) => S.save({ puts: [{ kind: "loan", data: { v: 1 } }] }));
  for (const v of [2, 3]) await a.use((S) => S.save({ puts: [{ id, kind: "loan", data: { v } }] }));
  await a.use((S) => S.save({ dels: [id] }));
  const h = (await a.use((S) => S.history())).filter((r) => r.id === id);
  assert.deepEqual(h.map((r) => [r.data.v, r.gone]).sort(), [[1, false], [2, false], [3, true]]);
  await a.use((S) => S.putBack(h.find((r) => r.data.v === 2), 0)); assert.equal(a.S.get(id).data.v, 2);
  await a.use((S) => S.save({ dels: [id] }));
});
test("two hundred small changes hide no deletion", async () => {
  const [gone, busy] = await a.use((S) => S.save({ puts: [{ kind: "loan", data: { name: "deleted first" } }, { kind: "note", data: {} }] }));
  await a.use((S) => S.save({ dels: [gone] }));
  const n = a.S.get(busy).rev;
  await w.db.batch(Array.from({ length: 230 }, (_, i) => w.db.prepare("INSERT INTO rec (id, rev, iv, ct, at, old_at) VALUES (?1, ?2, 'x', 'x', '2999', '2999')").bind(busy, -i - 1)));
  assert.ok((await a.use((S) => S.history())).some((r) => r.id === gone && r.gone));
  await w.db.prepare("DELETE FROM rec WHERE rev < 0").run(); assert.ok(n > 0);
  await a.use((S) => S.save({ dels: [busy] }));
});
test("an answer that never comes: the store is asked, and what is said is what is so", async () => {
  const lose = (more) => { after_ = async (p) => { if (p === "/api/commit") { after_ = more || null; throw new TypeError("network"); } }; };
  const id = C.newId();
  lose(); assert.equal(await code(a.use((S) => S.save({ puts: [{ id, kind: "loan", data: { v: 1 }, on: 0 }] }))), "none", "it landed, so it is saved");
  assert.equal(a.S.get(id).data.v, 1);
  lose(async () => { throw new TypeError("network"); });
  assert.equal(await code(a.use((S) => S.save({ puts: [{ id, kind: "loan", data: { v: 2 }, on: a.S.get(id).rev }] }))), "unsure"); after_ = null;
  assert.equal(await code(a.use((S) => S.save({ puts: [{ id, kind: "loan", data: { v: 2 }, on: a.S.get(id).rev }] }))), "none", "pressed again, it is no clash with itself");
  /* the same for a way in: never "nothing was changed" when the old words are gone */
  const raw = await a.use((S) => S.rawKey("pass", WORDS));
  lose(); assert.equal(await code(a.use((S) => S.setWay(raw, "pass", "words that landed after all here"))), "none");
  lose(async () => { throw new TypeError("network"); }); assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "unsure"); after_ = null;
  assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "none", "pressed again it goes on top of its own first write");
  /* the first landed unheard; the second never arrived, and the store shows the first: that is no "not saved" */
  lose(async () => { throw new TypeError("network"); }); assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "unsure"); after_ = null;
  { const real = globalThis.fetch; globalThis.fetch = async (p, o) => { if (p === "/api/commit") throw new TypeError("network"); return real(p, o); };
    assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "unsure"); globalThis.fetch = real; }
  assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "none");
  /* a passkey that holds the key in its id is marked so, and one kind is never read as the other */
  { const id = C.random(64); await a.use((S) => S.setWay(raw, "passkey", id, { cred: "cred-id", salt: C.b64e(C.random(32)), label: "x", by: "id" })); const [k] = a.S.ways("passkey");
    assert.equal(k.by, "id"); assert.ok(await a.use((S) => S.rawKey("passkey", id, k.id))); assert.equal(await C.unwrap(a.S.ways() && JSON.parse((await w.db.prepare("SELECT doc FROM keys").first()).doc).vault, { ...k, by: undefined }, id), null); await a.use((S) => S.dropWay(k.id)); }
  /* a passkey sent twice is one passkey */
  const key = { cred: "cred-twice", salt: C.b64e(C.random(32)), label: "x" };
  await a.use((S) => S.setWay(raw, "passkey", C.random(32), key)); await a.use((S) => S.setWay(raw, "passkey", C.random(32), key));
  assert.equal(a.S.ways("passkey").length, 1); await a.use((S) => S.dropWay(S.ways("passkey")[0].id));
  /* another device's record is no reason to refuse; its change to the ways in is */
  await b.open(); await b.use((S) => S.save({ puts: [{ kind: "note", data: {} }] })); assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "none");
  await b.use((S) => S.refresh()); await b.use((S) => S.setWay(raw, "paper", PAPER)); assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "moved"); assert.equal(await code(a.use((S) => S.setWay(raw, "pass", WORDS))), "none");
  const real = globalThis.fetch; globalThis.fetch = async (p, o) => { if (p === "/api/commit") throw new TypeError("network"); return real(p, o); };
  assert.equal(await code(a.use((S) => S.save({ puts: [{ kind: "note", data: {} }] }))), "offline", "it never arrived"); globalThis.fetch = real;
  await a.use((S) => S.save({ dels: [id] }));
});
test("a new way in is sealed round the true key, whatever becomes of the caller's copy", async () => {
  const raw = await a.use((S) => S.rawKey("pass", WORDS)), next = "mike november oscar papa quebec romeo";
  await a.use(async (S) => { const p = S.setWay(raw, "pass", next); raw.fill(0); await p; });
  await b.use(async (S) => { S.lock(); await S.fetchSealed(); const r = await S.rawKey("pass", next); assert.ok(r); await S.unlock(r); });
  assert.equal(await code(a.use((S) => S.setWay(new Uint8Array(32), "pass", "x"))), "tampered", "a key that is not this vault's makes no way in");
  await a.use(async (S) => S.setWay(await S.rawKey("paper", PAPER), "pass", WORDS));
});
test("a vault that locks holds nothing, whatever was on its way", async () => {
  const fid = await a.use((S) => S.putFile(C.random(99)));
  after_ = async (p) => { if (p.startsWith("/api/file/")) a.S.lock(); };
  assert.equal(await code(a.use((S) => S.getFile(fid))), "locked"); after_ = null;
  await a.open(); await b.open(); await b.use((S) => S.save({ puts: [{ kind: "note", data: {} }] }));
  after_ = async (p) => { if (p === "/api/vault") a.S.lock(); };
  assert.equal(await code(a.use((S) => S.save({ puts: [{ kind: "note", data: { name: "late" } }] }))), "locked"); after_ = null;
  for (const k of ["card", "account", "note"]) assert.equal(a.S.all(k).length, 0, k);
  await a.open();
});
test("a form left open is a clash with what was written since, even when this device has read it", async () => {
  const [id] = await a.use((S) => S.save({ puts: [{ kind: "account", data: { v: "first" } }] })), on = a.S.get(id).rev;
  await b.use(async (S) => { await S.refresh(); await S.save({ puts: [{ id, kind: "account", data: { v: "b" } }] }); });
  await a.use((S) => S.refresh());
  assert.equal(await code(a.use((S) => S.save({ puts: [{ id, kind: "account", data: { v: "stale" }, on }] }))), "clash");
  assert.equal(a.S.get(id).data.v, "b");
  await a.use((S) => S.save({ dels: [id] }));
});
test("a file a record still names is kept, and one that is gone does not hold its record back", async () => {
  const f1 = await a.use((S) => S.putFile(C.random(99))), [id] = await a.use((S) => S.save({ puts: [{ kind: "statement", data: { file: { id: f1 } } }], files: [f1] }));
  await a.use((S) => S.save({ puts: [{ id, kind: "statement", data: { file: null } }], filesGone: [f1] }));
  await a.use((S) => S.save({ puts: [{ id, kind: "statement", data: { file: { id: f1 } } }], keeps: [f1] }));
  assert.equal((await w.db.prepare("SELECT old_at FROM file WHERE id = ?1").bind(f1).first()).old_at, null);
  assert.equal(await code(a.use((S) => S.save({ puts: [{ id, kind: "statement", data: { v: 2 } }], keeps: [C.newId()] }))), "none");
  assert.equal(await code(a.use((S) => S.save({ puts: [{ id, kind: "statement", data: { v: 3 } }], files: [C.newId()] }))), "refused", "a file that never arrived is no record's, and nobody is called a liar for it");
  await a.use((S) => S.save({ dels: [id] }));
});
test("a vault that is damaged where it stands is brought back from a copy, over what is there", async () => {
  const good = await a.use((S) => S.copyNow()), want = a.S.all("card").map((r) => r.data);
  await a.use((S) => S.save({ puts: [{ kind: "loan", data: { name: "after the copy" } }] }));
  await w.db.prepare("UPDATE rec SET ct = 'AAAA' WHERE id = ?1 AND old_at IS NULL").bind(card).run();
  const c = await device("mend");
  assert.equal(await code(c.open()), "tampered");
  await c.use(async (S) => { const copy = S.readCopy(good); await S.restore(copy, await S.rawFrom(copy, "pass", WORDS)); });
  assert.deepEqual(c.S.all("card").map((r) => r.data), want); assert.equal(c.S.all("loan").filter((r) => r.data.name === "after the copy").length, 0);
  a.S.lock(); await a.open(); assert.equal(a.S.stale(), null, "it goes on from where it was, so no device takes it for an old one");
  assert.ok((await a.use((S) => S.history())).some((r) => r.data.name === "after the copy" && r.gone), "and what it replaced is kept");
  /* a copy of some other vault is not laid over this one */
  const other = JSON.parse(good); other.keysDoc = undefined; const doc = JSON.parse(other.keys); doc.vault = C.newId();
  const raw = C.random(32), v = await C.openVault(doc.vault, raw); doc.check = await C.checkOf(doc.vault, raw); doc.wraps = [await C.wrap(doc.vault, raw, "pass", WORDS), await C.wrap(doc.vault, raw, "paper", PAPER)];
  const keys = JSON.stringify(doc), idx = await C.sealIndex(v, { n: 1, kh: await C.digest(keys), recs: {} });
  assert.equal(await code(c.use((S) => S.restore(S.readCopy(JSON.stringify({ app: "qr-vault", v: 1, n: 1, keys, idx, recs: [] })), raw))), "other");
});
test("a vault of twelve megabytes goes back whole", async () => {
  const text = "x".repeat(300000), c = await device("large");
  await c.open();
  for (let i = 0; i < 3; i++) await c.use((S) => S.save({ puts: Array.from({ length: 10 }, () => ({ kind: "big", data: { text } })) }));
  const copy = await c.use((S) => S.copyNow()); assert.ok(copy.length > 12e6, String(copy.length));
  await c.use(async (S) => { const k = S.readCopy(copy); await S.restore(k, await S.rawFrom(k, "paper", PAPER)); });
  assert.equal(c.S.all("big").length, 30);
  await c.use((S) => S.save({ dels: S.all("big").map((r) => r.id) })); a.S.lock(); await a.open();
});
test("THE RESTORE DRILL: a night's copy, everything lost, the copy put back, every record and file the same", async () => {
  const pdf = C.random(5000);
  const fid = await a.use((S) => S.putFile(pdf));
  await a.use((S) => S.save({ puts: [{ kind: "statement", data: { owner: "x", file: { id: fid, name: "s.pdf", size: 5000 }, lines: [] } }], files: [fid] }));
  const was = [...["card", "account", "loan", "statement"].flatMap((k) => a.S.all(k))].map((r) => [r.id, r.kind, r.data]);
  assert.ok(was.length >= 5);
  await (await w.mf.getWorker()).scheduled({ scheduledTime: new Date(), cron: "x" });
  const [night] = await a.use((S) => S.copies());
  const saved = await a.use((S) => S.nightCopy(night.day));
  await wipe(w.db);
  const c = await device("fresh");
  await c.use(async (S) => {
    assert.equal(await S.fetchSealed(), false, "there is no vault");
    const copy = S.readCopy(saved);
    assert.equal(await S.rawFrom(copy, "pass", "not the words"), null);
    const raw = await S.rawFrom(copy, "paper", PAPER);
    await S.restore(copy, raw);
    assert.deepEqual(["card", "account", "loan", "statement"].flatMap((k) => S.all(k)).map((r) => [r.id, r.kind, r.data]).sort(), was.sort());
    assert.deepEqual(await S.getFile(fid), pdf);
    const st = S.all("statement")[0];
    await S.save({ puts: [{ id: st.id, kind: "statement", data: st.data }], files: [fid] });
    assert.equal((await w.db.prepare("SELECT old_at FROM file WHERE id = ?1").bind(fid).first()).old_at, null, "a file whose row was lost is known again once it is named");
    S.lock();
  });
  await c.open();
  await c.use((S) => S.save({ puts: [{ kind: "note", data: {} }] }));
  a.S.lock(); await a.open();
  assert.ok(a.S.stale(), "a device from before is told the vault it knew was newer");
  assert.equal(await code(c.use(async (S) => S.readCopy("{}"))), "shape");
  assert.equal(await code(c.use(async (S) => { const copy = S.readCopy(saved); copy.recs.pop(); await S.restore(copy, await S.rawFrom(copy, "pass", WORDS)); })), "tampered", "a damaged copy is refused before anything is written");
});
