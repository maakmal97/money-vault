/* The full backup, and the vaults that are already out there. Everything lost means everything: the tables and both buckets. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { start, wipeAll, ROOT } from "./kit.mjs";
import * as C from "../src/app/crypto.js";
import { pack, unpack } from "../src/app/backup.js";
import { cleanKeys } from "../src/worker.js";

const B = "https://vault.example", WORDS = "alpha bravo charlie delta echo foxtrot", PAPER = C.random(32), OLD = JSON.parse(readFileSync(join(ROOT, "test/fixtures/vault-1.1.1.json"), "utf8"));
let w, S; const sent = [];
const code = async (p) => { try { await p; } catch (e) { return e.code || String(e); } return "none"; };
const bytes = async (b) => new Uint8Array(await b.arrayBuffer());
before(async () => {
  w = await start(); const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  globalThis.fetch = async (path, o = {}) => { if (o.body) sent.push(typeof o.body === "string" ? o.body : Buffer.from(o.body).toString("latin1"));
    const r = await w.mf.dispatchFetch(B + path, { method: o.method || "GET", body: o.body, redirect: "manual", headers: { "cf-access-jwt-assertion": w.token, origin: B, "sec-fetch-site": "same-origin", ...(o.headers || {}) } }); return new Response(await r.arrayBuffer(), { status: r.status }); };
  S = await import("../src/app/store.js");
});
after(() => { delete globalThis.localStorage; return w.mf.dispose(); });

const pdfs = Array.from({ length: 25 }, (_, i) => C.random(2000 + i)); let blob, was;
const stand = () => ["account", "statement"].flatMap((k) => S.all(k)).map((r) => [r.id, r.kind, r.data]).sort();
test("THE FULL RESTORE: records and files into one sealed file, everything lost, all of it back in an empty vault", async () => {
  await S.fetchSealed(); await S.create(WORDS, PAPER);
  const acc = C.newId(); await S.save({ puts: [{ id: acc, kind: "account", data: { name: "Quokka Current", number: "900800700" } }] });
  for (const p of pdfs) { const f = await S.putFile(p); await S.save({ files: [f], puts: [{ kind: "statement", data: { owner: acc, lines: [], file: { id: f, name: "s" + p.length + ".pdf", size: p.length } } }] }); }
  was = stand(); const steps = [], got = await S.backup((i, n) => steps.push(i + "/" + n)); blob = got.blob;
  assert.deepEqual([got.records, got.files, got.missing.length, steps.length, steps[24]], [26, 25, 0, 25, "25/25"]);
  const t = Buffer.from(await bytes(blob)).toString("latin1"); for (const s of ["Quokka", "900800700", ".pdf", "statement", "alpha", Buffer.from(pdfs[0].subarray(0, 12)).toString("latin1")]) assert.ok(!t.includes(s), "it cannot be read: " + s);
  S.lock(); await wipeAll(w); sent.length = 0;
  assert.equal(await S.fetchSealed(), false, "nothing is left"); assert.equal((await w.files.list()).objects.length + (await w.second.list()).objects.length, 0);
  const { copy, files } = await S.readBackup(blob); assert.equal(await S.rawFrom(copy, "pass", "not the words"), null);
  const back = await S.restore(copy, await S.rawFrom(copy, "paper", PAPER), files);
  assert.deepEqual([back.records, back.files, back.missing.length], [26, 25, 0]); assert.deepEqual(stand(), was);
  for (const p of pdfs) { const s = S.all("statement").find((r) => r.data.file.size === p.length); assert.deepEqual(await S.getFile(s.data.file.id), p); }
  assert.ok(!sent.join("").includes("Quokka") && !sent.join("").includes("900800700"), "and nothing readable went up on the way");
  assert.equal((await S.stored()).length, 25, "every file is known to the store, so none is cleared away");
});
test("a restore broken off half way is done again and is whole", async () => {
  S.lock(); await wipeAll(w); const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (p, o) => { if (o && o.method === "PUT" && ++n > 10) throw new TypeError("network"); return real(p, o); };
  let { copy, files } = await S.readBackup(blob); assert.equal(await code(S.restore(copy, await S.rawFrom(copy, "pass", WORDS), files)), "offline"); globalThis.fetch = real;
  assert.equal(await S.fetchSealed(), false, "no vault stands without its files");
  ({ copy, files } = await S.readBackup(blob)); const got = await S.restore(copy, await S.rawFrom(copy, "pass", WORDS), files); assert.deepEqual([got.files, got.missing.length], [25, 0]); assert.deepEqual(stand(), was);
});
test("a file that was tampered with in a backup is not put back, and is named", async () => {
  S.lock(); await wipeAll(w); const { copy, files } = await S.readBackup(blob), [id] = files.keys(), b = await bytes(files.get(id)); b[40] ^= 1; files.set(id, new Blob([b]));
  const got = await S.restore(copy, await S.rawFrom(copy, "pass", WORDS), files); assert.deepEqual([got.files, got.missing.map((r) => r.data.file.id)], [24, [id]]); assert.equal(await w.files.head("f/" + id), null);
  /* and a backup made now says what it could not hold */
  const next = await S.backup(); assert.deepEqual([next.files, next.missing.length], [24, 1]);
});
test("a backup cut short, or none, or a newer one, is known for what it is before anything is written", async () => {
  const n = JSON.parse(await S.copyNow()).n;
  for (const at of [5, 60, 5000, blob.size - 1]) assert.ok(["cut", "shape"].includes(await code(S.readBackup(blob.slice(0, at)))), String(at));
  assert.equal(await code(S.readBackup(blob.slice(0, blob.size - 1))), "cut"); assert.equal(await code(S.readBackup(new Blob(["hello there, this is no backup"]))), "shape");
  const b = await bytes(blob), t = Buffer.from(b).toString("latin1").replace('"kind":"backup","v":1', '"kind":"backup","v":2'); assert.equal(await code(S.readBackup(new Blob([Buffer.from(t, "latin1")]))), "newer");
  const p = await unpack(pack("{}", [["a".repeat(32), new Uint8Array(3)]])); assert.equal(p.copy, "{}"); assert.equal((await bytes(p.files.get("a".repeat(32)))).length, 3); assert.equal(JSON.parse(await S.copyNow()).n, n);
  /* a head that is no object, and a copy with no ways in: each is a word he is told, never a fault of the page's own */
  const headed = (h) => { const t = new TextEncoder().encode(h), s = new Uint8Array(4); new DataView(s.buffer).setUint32(0, t.length); return new Blob(["QVB1", s, t]); };
  for (const h of ["null", "5", "[]", "{}"]) { assert.equal(await unpack(headed(h)), "none", h); assert.equal(await code(S.readBackup(headed(h))), "shape", h); }
  for (const k of [{ keys: null, recs: null }, { keys: "{}" }, { keys: '{"wraps":5}' }]) assert.equal(await code((async () => S.readCopy(JSON.stringify({ app: "qr-vault", v: 1, n: 1, ...k })))()), "shape", JSON.stringify(k));
});
test("one bucket gone: the night's second copy opens, and a first copy that is damaged is passed over for it", async () => {
  await (await w.mf.getWorker()).scheduled({ scheduledTime: new Date(), cron: "x" });
  const [x, y] = S.all("statement").filter((r) => pdfs.some((p) => p.length === r.data.file.size)), real = (r) => pdfs.find((p) => p.length === r.data.file.size), there = new Set((await S.stored()).map((f) => f.id));
  const two = S.all("statement").filter((r) => there.has(r.data.file.id)).slice(0, 2); assert.ok(x && y);
  await w.files.delete("f/" + two[0].data.file.id); assert.deepEqual(await S.getFile(two[0].data.file.id), real(two[0]));
  await w.files.put("f/" + two[1].data.file.id, Buffer.alloc(300, 5)); assert.deepEqual(await S.getFile(two[1].data.file.id), real(two[1]));
});
test("a night's copy put back where the tables were lost finds every one of its files, more than twenty, in either bucket", async () => {
  const [night] = await S.copies(), text = await S.nightCopy(night.day), ids = S.all("statement").map((r) => r.data.file.id); S.lock();
  for (const t of ["idx", "keys", "rec", "file"]) await w.db.prepare("DELETE FROM " + t).run();
  for (const id of ids.slice(0, 5)) await w.files.delete("f/" + id);
  const copy = S.readCopy(text), got = await S.restore(copy, await S.rawFrom(copy, "pass", WORDS)); assert.deepEqual([got.files, got.missing.length], [24, 1]);
});
test("A VAULT SEALED BY 1.1.1 STILL OPENS, by every way in, its records and its file, and still goes back", async () => {
  S.lock(); await wipeAll(w); const copy = S.readCopy(OLD.copy); assert.ok(cleanKeys(copy.keys), "and the Worker still takes its ways in");
  const id = (cred) => copy.keysDoc.wraps.find((x) => x.cred === cred).id, raws = [await S.rawFrom(copy, "pass", OLD.words), await S.rawFrom(copy, "paper", C.b64d(OLD.paper)), await S.rawFrom(copy, "passkey", C.b64d(OLD.prf), id("old-prf")), await S.rawFrom(copy, "passkey", C.b64d(OLD.uid), id("old-id"))];
  for (const r of raws) assert.equal(r && r.length, 32); assert.equal(new Set(raws.map(C.hex)).size, 1);
  /* as an old copy: a file of JSON, with its statement's file from the store as it was */
  await w.files.put("f/" + OLD.file.id, Buffer.from(OLD.file.sealed, "base64"));
  const read = await S.readBackup(new Blob([OLD.copy])), got = await S.restore(read.copy, raws[0], read.files); assert.deepEqual([got.records, got.files, got.missing.length], [5, 1, 0]);
  assert.equal(S.all("account")[0].data.name, "Quokka Current"); assert.equal(S.all("card")[0].data.number, "5555555555554444"); assert.equal(S.all("statement")[0].data.lines[0].cat, "Income");
  assert.equal(new TextDecoder().decode(await S.getFile(OLD.file.id)), OLD.file.text);
});
test("a key that opens and is not the one the vault vouches for is wiped before it is refused", async () => {
  const copy = S.readCopy(OLD.copy), real = SubtleCrypto.prototype.decrypt, opened = []; copy.keysDoc.check = "0".repeat(32);
  SubtleCrypto.prototype.decrypt = async function (...a) { const b = await real.apply(this, a); opened.push(new Uint8Array(b)); return b; };
  try { assert.equal(await code(S.rawFrom(copy, "paper", C.b64d(OLD.paper))), "tampered"); } finally { SubtleCrypto.prototype.decrypt = real; }
  assert.deepEqual(opened.map((x) => [x.length, x.every((y) => y === 0)]), [[32, true]]);
});
test("a vault that could not be made leaves no key behind", async () => {
  S.lock(); await wipeAll(w); await S.fetchSealed();
  const real = globalThis.fetch, handed = [];
  crypto.getRandomValues = function (a) { handed.push(a); return Object.getPrototypeOf(crypto).getRandomValues.call(crypto, a); };
  globalThis.fetch = async (p, o) => { if (o && o.method === "POST") throw new TypeError("network"); return real(p, o); };
  try { assert.ok(["offline", "unsure"].includes(await code(S.create(WORDS, PAPER)))); } finally { globalThis.fetch = real; delete crypto.getRandomValues; }
  const raw = handed.find((a) => a.length === 32);
  assert.ok(raw && raw.every((x) => x === 0), "the key that was made is wiped though nothing was written");
  assert.equal(await S.fetchSealed(), false, "and no vault stands");
});
