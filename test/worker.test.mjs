/* The Worker's own rules, in the runtime it ships to. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, signer, wipe, OWNER, AUD } from "./kit.mjs";

let w; const B = "https://vault.example";
const id = (n) => String(n).padStart(32, "0"), box = (s = "x") => ({ iv: "AAAAAAAAAAAAAAAA", ct: Buffer.from(s.repeat(40)).toString("base64") });
const wrapped = () => ({ iv: "AAAAAAAAAAAAAAAA", ct: Buffer.alloc(48).toString("base64") });
const keys = (kv = 1, vault = id(9), more = []) => JSON.stringify({ v: 1, vault, kv, check: id(1), wraps: [{ id: id(1), kind: "pass", at: "2026-12-27T00:00:00.000Z", salt: "AAAA", iter: 600000, ...wrapped() }, { id: id(2), kind: "paper", at: "2026-12-27T00:00:00.000Z", ...wrapped() }, ...more] });
const get = (p, o = {}) => w.mf.dispatchFetch(B + p, { redirect: "manual", ...o, headers: { "cf-access-jwt-assertion": w.token, ...(o.headers || {}) } });
const OWN = { origin: B, "sec-fetch-site": "same-origin", "x-vault": "1" };
const post = (o, headers = {}) => get("/api/commit", { method: "POST", body: JSON.stringify(o), headers: { ...OWN, "content-type": "application/json", ...headers } });
const vault = async () => (await get("/api/vault")).json();

before(async () => { w = await start(); });
after(() => w.mf.dispose());

test("nobody but the owner, by a good pass, for this address", async () => {
  const t = w.signer.token, now = Math.floor(Date.now() / 1000), other = await signer();
  const bad = { none: "", junk: "a.b.c", other: await t({ email: "someone@example.com" }), nobody: await t({ email: undefined }), late: await t({ exp: now - 1 }), forever: await t({ exp: undefined }), early: await t({ nbf: now + 600 }),
    aud: await t({ aud: ["b".repeat(64)] }), iss: await t({ iss: "https://evil.cloudflareaccess.com" }), alg: await t({}, { alg: "none" }), kid: await t({}, { kid: "k2" }), signed: await other.token(),
    changed: w.token.split(".").map((x, i) => (i === 1 ? Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(x, "base64url")), exp: now + 9e6 })).toString("base64url") : x)).join(".") };
  for (const [name, tok] of Object.entries(bad)) for (const p of ["/", "/app.js", "/rev.json", "/api/vault"]) {
    const r = await get(p, { headers: { "cf-access-jwt-assertion": tok } });
    assert.equal(r.status, 401, name + " " + p);
    assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  { const r = await get("/", { headers: { "cf-access-jwt-assertion": "" } }); assert.ok(/^text\/html/.test(r.headers.get("content-type")) && /name="viewport" content="width=device-width/.test(await r.text()), "a phone lays the refusal out at its own width"); }
  assert.equal((await get("/api/vault")).status, 200);
  assert.equal((await get("/api/vault", { headers: { "cf-access-jwt-assertion": "", cookie: "a=b; CF_Authorization=" + w.token } })).status, 200, "the cookie carries the same pass");
  assert.equal((await get("/api/vault", { headers: { "cf-access-jwt-assertion": await t({ email: OWNER.toUpperCase(), aud: AUD }) } })).status, 200);
});
test("a secret missing or empty shuts every route", async () => {
  /* a pass whose own field is as empty as the setting: a service token carries no address */
  const HOLLOW = { VAULT_TEAM: { iss: "https://.cloudflareaccess.com" }, VAULT_AUD: { aud: "" }, VAULT_OWNER: { email: "" } };
  const ROUTES = [["GET", "/"], ["GET", "/app.js"], ["GET", "/rev.json"], ["GET", "/api/vault"], ["GET", "/api/history"], ["GET", "/api/copies"], ["GET", "/api/files"], ["GET", "/api/file/" + id(1)], ["POST", "/api/commit"], ["PUT", "/api/file/" + id(1)], ["GET", "/api/nothing"]];
  for (const k of Object.keys(HOLLOW)) for (const [how, value] of [["missing", undefined], ["empty", ""], ["blank", "  "]]) {
    const x = await start({ signer: w.signer, bindings: { [k]: value } });
    try {
      for (const [name, tok] of [["a good pass", w.token], ["a hollow pass", await w.signer.token(HOLLOW[k])]]) for (const [method, p] of ROUTES) {
        const r = await x.mf.dispatchFetch(B + p, { method, redirect: "manual", headers: { ...OWN, "cf-access-jwt-assertion": tok }, ...(method === "GET" ? {} : { body: "{}" }) });
        assert.equal(r.status, 401, k + " " + how + ", " + name + ", " + method + " " + p);
        await r.arrayBuffer();
      }
    } finally { await x.mf.dispose(); }
  }
});
test("a write comes from this address's own page or not at all", async () => {
  const body = { base: 0, idx: { n: 1, ...box() }, keys: keys(), puts: [] };
  for (const h of [{ origin: "https://evil.example" }, { origin: "" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "none" }, { "x-vault": "" }]) assert.equal((await post(body, h)).status, 403, JSON.stringify(h));
  assert.equal((await get("/api/file/" + id(1), { method: "PUT", body: "x".repeat(64) })).status, 403);
  assert.equal((await vault()).n, 0, "nothing was kept");
  assert.equal((await get("/", { method: "POST", headers: OWN })).status, 405);
});
test("only the shape the page writes", async () => {
  const good = { base: 0, idx: { n: 1, ...box() }, keys: keys(), puts: [{ id: id(3), rev: 1, ...box() }] };
  const p = good.puts[0], k = (o) => JSON.stringify({ ...JSON.parse(keys()), ...o }), ws = JSON.parse(keys()).wraps;
  const bad = { "not json": null, plain: { ...good, balance: 5 }, "skips a number": { ...good, idx: { ...good.idx, n: 3 } }, "no iv": { ...good, idx: { n: 1, ct: "AAAA" } }, "a record in the clear": { ...good, puts: [{ ...p, name: "A bank" }] },
    "ct not sealed": { ...good, puts: [{ ...p, ct: "A bank, 1,234.50" }] }, "a bad id": { ...good, puts: [{ ...p, id: "x" }] }, "rev 0": { ...good, puts: [{ ...p, rev: 0 }] }, "one record twice": { ...good, puts: [p, p] }, "put and deleted": { ...good, dels: [p.id] },
    "no keys on the first": { ...good, keys: undefined }, "a bare key": { ...good, keys: k({ raw: "AAAA" }) }, "no paper key": { ...good, keys: k({ wraps: [ws[0]] }) }, "two passphrases": { ...good, keys: k({ wraps: [ws[0], { ...ws[0], id: id(5) }, ws[1]] }) },
    "a cheap stretch": { ...good, keys: k({ wraps: [{ ...ws[0], iter: 1000 }, ws[1]] }) }, "a way with more in it": { ...good, keys: k({ wraps: [ws[0], { ...ws[1], secret: "x" }] }) }, "another kind of way": { ...good, keys: k({ wraps: [...ws, { ...ws[1], kind: "constructor" }] }) },
    "a passkey of an unknown sort": { ...good, keys: k({ wraps: [...ws, { ...ws[1], id: id(7), kind: "passkey", cred: "c", salt: "AAAA", label: "x", by: "other" }] }) }, "a passkey with no credential": { ...good, keys: k({ wraps: [...ws, { ...ws[1], id: id(7), kind: "passkey" }] }) }, "a file nobody sent": { ...good, files: [id(77)] },
    /* a way in holds nothing to read and nothing the page could not open again: words where its day stands, a salt that is none, a stretch past the page's own ceiling, one id twice */
    "words where a day stands": { ...good, keys: k({ wraps: [{ ...ws[0], at: "A bank, 1,234.50" }, ws[1]] }) }, "no day at all": { ...good, keys: k({ wraps: [ws[0], { ...ws[1], at: undefined }] }) }, "a salt that is an object": { ...good, keys: k({ wraps: [{ ...ws[0], salt: { a: 1 } }, ws[1]] }) },
    "a salt in plain words": { ...good, keys: k({ wraps: [{ ...ws[0], salt: "a bank and a figure" }, ws[1]] }) }, "a stretch no phone would finish": { ...good, keys: k({ wraps: [{ ...ws[0], iter: 6e9 }, ws[1]] }) }, "two ways with one id": { ...good, keys: k({ wraps: [ws[0], { ...ws[1], id: ws[0].id }] }) } };
  for (const [name, b] of Object.entries(bad)) { const r = await post(b); assert.ok([400, 409].includes(r.status), name + " " + r.status); }
  assert.equal((await vault()).n, 0);
  assert.equal((await w.db.prepare("SELECT COUNT(*) c FROM rec").first()).c, 0);
  assert.equal((await post({ ...good, puts: [] })).status, 200);
  await wipe(w.db);
});
test("a write on an old copy keeps nothing, and one that lands lands whole", async () => {
  assert.equal((await post({ base: 0, idx: { n: 1, ...box("a") }, keys: keys(), puts: [{ id: id(1), rev: 1, ...box("a") }, { id: id(2), rev: 1, ...box("b") }] })).status, 200);
  assert.equal((await post({ base: 1, idx: { n: 2, ...box("b") }, puts: [{ id: id(1), rev: 2, ...box("c") }] })).status, 200);
  assert.equal((await post({ base: 1, idx: { n: 2, ...box("z") }, puts: [{ id: id(3), rev: 1, ...box("z") }], dels: [id(1)] })).status, 409);
  assert.equal((await post({ base: 0, idx: { n: 1, ...box("z") }, keys: keys(5, id(8)) })).status, 409, "a second vault does not go over the first");
  assert.equal((await post({ base: 2, idx: { n: 3, ...box("z") }, keys: keys(2, id(8)) })).status, 409, "nor its keys");
  assert.equal((await post({ base: 2, idx: { n: 3, ...box("z") }, keys: keys(1) })).status, 409, "keys only go up");
  assert.equal((await post({ base: 2, idx: { n: 3, ...box("z") }, puts: [{ id: id(1), rev: 2, ...box("z") }] })).status, 409, "a revision is never written over");
  const v = await vault();
  assert.deepEqual([v.n, v.idx.ct, v.recs.map((r) => [r.id, r.rev, r.ct])], [2, box("b").ct, [[id(1), 2, box("c").ct], [id(2), 1, box("b").ct]]]);
  assert.equal((await w.db.prepare("SELECT COUNT(*) c FROM guard").first()).c, 0);
  assert.equal((await w.db.prepare("SELECT COUNT(*) c FROM idx").first()).c, 1);
  const race = await Promise.all([1, 2, 3, 4, 5].map((n) => post({ base: 2, idx: { n: 3, ...box(String(n)) }, puts: [{ id: id(10 + n), rev: 1, ...box(String(n)) }] })));
  assert.equal(race.filter((r) => r.status === 200).length, 1, "five at once: one lands");
  assert.equal((await vault()).recs.length, 3);
});
test("a new set of keys leaves none of the old", async () => {
  assert.equal((await post({ base: 3, idx: { n: 4, ...box() }, keys: keys(2) })).status, 200);
  const r = await w.db.prepare("SELECT kv FROM keys").all();
  assert.deepEqual(r.results.map((x) => x.kv), [2]);
});
test("a delete is kept thirty days, then goes; the night's copy is made first and kept thirty five", async () => {
  assert.equal((await post({ base: 4, idx: { n: 5, ...box() }, dels: [id(2)] })).status, 200);
  assert.ok((await (await get("/api/history")).json()).rows.some((r) => r.id === id(2) && r.old_at));
  const run = async (d) => (await w.mf.getWorker()).scheduled({ scheduledTime: d, cron: "17 18 * * *" });
  const t0 = Date.now(), day = (n) => new Date(t0 + n * 864e5);
  await run(day(29));
  assert.ok((await (await get("/api/history")).json()).rows.some((r) => r.id === id(2)));
  await run(day(31));
  assert.equal((await (await get("/api/history")).json()).rows.length, 0);
  assert.equal((await vault()).recs.length, 2, "what stands is not touched");
  await run(day(65));
  const days = (await (await get("/api/copies")).json()).copies.map((c) => c.day);
  assert.deepEqual(days, [day(65), day(31)].map((d) => d.toISOString().slice(0, 10)), "newest first, and day 29's gone");
  const c = await (await get("/api/copies/" + days[0])).json(), v = await vault();
  assert.deepEqual([c.keys, c.idx, c.recs, c.n], [v.keys, v.idx, v.recs, v.n]);
  assert.equal((await get("/api/copies/2020-01-01")).status, 404);
  assert.equal((await get("/api/copies/..%2Ff%2F" + id(1))).status, 404);
});
test("a file is stored once, kept while a record names it, and goes when no nightly copy can name it", async () => {
  const put = (n, b) => get("/api/file/" + id(n), { method: "PUT", body: b, headers: { ...OWN, "content-type": "application/octet-stream" } });
  const bytes = Buffer.alloc(100, 7);
  assert.equal((await put(50, bytes)).status, 200);
  assert.equal((await put(50, Buffer.alloc(100, 8))).status, 409, "never written over");
  assert.equal((await put(51, bytes)).status, 200);
  assert.equal((await put(52, "short")).status, 400);
  /* a fault of the store's own is told as one, and no bytes are put where no row names them */
  await w.db.prepare("ALTER TABLE file RENAME TO file_away").run();
  try { assert.equal((await put(53, bytes)).status, 500, "the store failed, and that is what is said"); assert.equal(await w.files.head("f/" + id(53)), null, "no bytes without their row"); }
  finally { await w.db.prepare("ALTER TABLE file_away RENAME TO file").run(); }
  assert.deepEqual(Buffer.from(await (await get("/api/file/" + id(50))).arrayBuffer()), bytes);
  assert.equal((await post({ base: 5, idx: { n: 6, ...box() }, files: [id(50)] })).status, 200);
  const run = async (n) => (await w.mf.getWorker()).scheduled({ scheduledTime: new Date(Date.now() + n * 864e5), cron: "x" });
  await run(37);
  assert.equal((await get("/api/file/" + id(50))).status, 200);
  assert.equal((await get("/api/file/" + id(51))).status, 404, "one no record named");
  assert.equal((await post({ base: 6, idx: { n: 7, ...box() }, filesGone: [id(50)] })).status, 200);
  await run(35); assert.equal((await get("/api/file/" + id(50))).status, 200, "a copy of 35 days ago still finds its file");
  await run(37); assert.equal((await get("/api/file/" + id(50))).status, 404);
});
test("every file is copied to the second bucket the night after, and is had from there when the first has lost it", async () => {
  const put = (n, b) => get("/api/file/" + id(n), { method: "PUT", body: b, headers: { ...OWN, "content-type": "application/octet-stream" } }), night = async () => (await w.mf.getWorker()).scheduled({ scheduledTime: new Date(), cron: "x" });
  const bytes = Buffer.alloc(100, 9), list = async () => (await (await get("/api/files")).json()).files, n = (await vault()).n;
  await put(61, bytes); await new Promise((r) => setTimeout(r, 5)); await put(60, bytes); assert.equal((await post({ base: n, idx: { n: n + 1, ...box() }, files: [id(60), id(61)] })).status, 200);
  assert.deepEqual((await list()).map((f) => f.second), [0, 0]); await w.files.delete("f/" + id(61));
  await night(); assert.deepEqual((await list()).map((f) => [f.id, f.second]), [[id(60), 1], [id(61), 0]], "one that is lost stops no other");
  await w.files.delete("f/" + id(60)); assert.deepEqual(Buffer.from(await (await get("/api/file/" + id(60))).arrayBuffer()), bytes);
  assert.equal((await put(60, Buffer.alloc(100, 1))).status, 409, "and is still never written over"); assert.equal((await put(61, bytes)).status, 200, "one that is in neither may be brought back");
  const [day] = (await (await get("/api/copies")).json()).copies; await w.files.delete("copy/" + day.day + ".json");
  assert.equal((await (await get("/api/copies")).json()).copies[0].day, day.day); assert.equal((await get("/api/copies/" + day.day)).status, 200, "a night's copy too");
  assert.equal((await fetch(new URL("/api/files", w.url))).status, 401, "and none of it without a pass");
});
test("a thousand records at once, as a restore writes them", async () => {
  await wipe(w.db);
  const ct = "A".repeat(4096);
  const r = await post({ base: 0, idx: { n: 1, ...box() }, keys: keys(), puts: Array.from({ length: 1000 }, (_, i) => ({ id: id(1000 + i), rev: 1, iv: "AAAAAAAAAAAAAAAA", ct })) });
  assert.equal(r.status, 200);
  assert.equal((await vault()).recs.length, 1000);
  await wipe(w.db);
});
test("no route answers that is not named", async () => {
  for (const [p, m] of [["/api/", "GET"], ["/api/keys", "GET"], ["/api/commit", "GET"], ["/api/vault", "POST"], ["/api/vault", "DELETE"], ["/api/file/x", "GET"], ["/api/file/" + id(1), "DELETE"]]) assert.equal((await get(p, { method: m, headers: OWN })).status, 404, m + " " + p);
});
