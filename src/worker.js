/* The vault's Worker. It stores what it cannot read.
 *
 * Every byte of finance data arrives sealed by the page (src/app/crypto.js) and leaves the same way. This file holds no key,
 * asks for none, and must never gain one: a route that takes a passphrase, a key or a plain figure is a fault, not a feature.
 *
 * TWO LOCKS BEFORE THE VAULT'S OWN. Cloudflare Access covers the whole address and signs one person in for 24 hours. The
 * Worker then checks that pass itself on EVERY request, the page's own files included: signature against the team's published
 * keys, issuer, audience, expiry and the owner's address. A missing setting means no, so a deploy before the Access
 * application exists serves nothing to anyone.
 *
 * A WRITE NAMES THE COPY IT WAS MADE ON. Each commit carries the number of the index it read; if another device has written
 * since, nothing of it is kept and the answer is 409. Everything in one commit lands or none of it does (one D1 batch). */

const SECURITY = {
  "x-robots-tag": "noindex, nofollow, noarchive, nosnippet",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "geolocation=(), microphone=(), camera=(), payment=(), usb=(), midi=(), magnetometer=(), gyroscope=(), " +
    "accelerometer=(), publickey-credentials-get=(self), publickey-credentials-create=(self)",
  "content-security-policy": ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "connect-src 'self'",
    "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    "require-trusted-types-for 'script'", "trusted-types 'none'"].join("; "),
};
const HELD_DAYS = 30;   /* how long a replaced or deleted record can still be brought back */
const COPY_DAYS = 35;   /* how long a nightly copy is kept */
const FILE_DAYS = 36;   /* how long a file no record names is kept: until no nightly copy names it either */
const A_NIGHT = 200;    /* files put in the second bucket in one night, at most */
const MAX_JSON = 24 * 1024 * 1024;   /* a whole vault brought back in one write: decades of statements */
const MAX_CHUNK = 900 * 1024;    /* one statement's rows as JSON; D1 takes a value of 2 MB at most */
const MAX_CT = 700 * 1024;       /* one sealed record */
const MAX_FILE = 20 * 1024 * 1024;

const ID = /^[0-9a-f]{32}$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const COPY = /^\d{4}-\d{2}-\d{2}$/;
const WHEN = /^[0-9TZ:.+-]{1,40}$/;   /* the letters a day and its time are written in, and no others */

const text = (body, status) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...SECURITY } });
/* the one page he may meet with no pass: in markup, or a phone lays plain text out 980px wide and draws it at 5px */
const page = (words, status) => new Response('<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Money Vault</title><p>' + words + '</p>',
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...SECURITY } });
const json = (body, status) => new Response(typeof body === "string" ? body : JSON.stringify(body),
  { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SECURITY } });
const refuse = (status, error) => json({ ok: false, error }, status);

/* ---- who is asking ---- */

function b64url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function cookie(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}
let certs = { iss: "", at: 0, keys: [] };
async function signingKey(iss, kid) {
  const fresh = () => certs.iss === iss && Date.now() - certs.at < 3600000 && certs.keys.find((k) => k.kid === kid && k.kty === "RSA");
  if (!fresh()) certs = { iss, at: Date.now(), keys: (await (await fetch(iss + "/cdn-cgi/access/certs")).json()).keys || [] };
  return fresh() || null;
}
/** The owner, or null. Never throws: a malformed pass, an unreachable key server, an unset variable and anybody else all read as nobody. */
export async function identity(request, env) {
  const team = String(env.VAULT_TEAM || "").trim(), aud = String(env.VAULT_AUD || "").trim(), owner = String(env.VAULT_OWNER || "").trim().toLowerCase();
  if (!team || !aud || !owner) return null;
  const parts = (request.headers.get("cf-access-jwt-assertion") || cookie(request, "CF_Authorization")).split(".");
  if (parts.length !== 3) return null;
  try {
    const dec = new TextDecoder(), header = JSON.parse(dec.decode(b64url(parts[0]))), claims = JSON.parse(dec.decode(b64url(parts[1])));
    const iss = "https://" + team + ".cloudflareaccess.com", now = Date.now() / 1000;
    if (header.alg !== "RS256" || claims.iss !== iss || ![].concat(claims.aud).includes(aud)) return null;
    if (typeof claims.exp !== "number" || claims.exp <= now || (typeof claims.nbf === "number" && claims.nbf > now + 60)) return null;
    const jwk = await signingKey(iss, header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const good = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
    return good && String(claims.email || "").trim().toLowerCase() === owner ? { email: owner } : null;
  } catch (e) { return null; }
}
/** A write comes from this address's own page, or not at all: another site cannot spend his sign-in. */
function ownPage(request, url) {
  const site = request.headers.get("sec-fetch-site");
  return request.headers.get("origin") === url.origin && (site === null || site === "same-origin") && request.headers.get("x-vault") === "1";
}

/* ---- what a write may hold ---- */

const box = (o, max) => o && typeof o === "object" && typeof o.iv === "string" && o.iv.length === 16 && B64.test(o.iv) &&
  typeof o.ct === "string" && o.ct.length <= max && B64.test(o.ct);
const count = (n) => Number.isSafeInteger(n) && n > 0;
const ids = (a) => Array.isArray(a) && a.length <= 5000 && a.every((x) => ID.test(x)) && new Set(a).size === a.length;
const WAYS = { pass: ["salt", "iter"], paper: [], passkey: ["cred", "salt", "label", "by"] };
/** The keys document, or null: only wrapped keys, in the shape the page writes, with at least the passphrase and the paper key. */
export function cleanKeys(doc) {
  if (typeof doc !== "string" || doc.length > 64 * 1024) return null;
  let k; try { k = JSON.parse(doc); } catch (e) { return null; }
  if (!k || k.v !== 1 || !ID.test(k.vault) || !count(k.kv) || !/^[0-9a-f]{32}$/.test(k.check) || !Array.isArray(k.wraps) || k.wraps.length > 24) return null;
  if (Object.keys(k).some((x) => !["v", "vault", "kv", "check", "wraps"].includes(x))) return null;
  for (const w of k.wraps) {
    if (!w || !Object.prototype.hasOwnProperty.call(WAYS, w.kind) || !ID.test(w.id) || !box(w, 128)) return null;
    if (Object.keys(w).some((x) => !["id", "kind", "at", "iv", "ct", ...WAYS[w.kind]].includes(x))) return null;
    /* nothing to read stands in a way in: its day is a day's own letters, as the page writes it, and never words */
    if (!(typeof w.at === "string" && WHEN.test(w.at))) return null;
    /* and none the page could not open again: a stretch within the page's own ceiling (crypto.js, STRETCH_MAX), a salt that is one */
    if (w.kind === "pass" && !(Number.isInteger(w.iter) && w.iter >= 600000 && w.iter <= 5000000 && typeof w.salt === "string" && B64.test(w.salt) && w.salt.length <= 64)) return null;
    if (w.by !== undefined && w.by !== "id") return null;
    if (w.kind === "passkey" && !(typeof w.cred === "string" && w.cred.length > 0 && w.cred.length <= 1400 && /^[A-Za-z0-9_-]+$/.test(w.cred) && typeof w.salt === "string" && B64.test(w.salt) &&
      w.salt.length <= 64 && typeof w.label === "string" && w.label.length <= 60)) return null;
  }
  if (new Set(k.wraps.map((w) => w.id)).size !== k.wraps.length) return null;   /* a way is dropped by its id: no two share one */
  const has = (kind) => k.wraps.filter((w) => w.kind === kind).length;
  return has("pass") === 1 && has("paper") === 1 ? k : null;
}
/** One write, checked: {base, idx, keys?, puts, dels, files, keeps, filesGone}. Anything else in it is a refusal, never dropped in silence. */
function cleanCommit(o) {
  if (!o || typeof o !== "object") return null;
  if (Object.keys(o).some((x) => !["base", "idx", "keys", "puts", "dels", "files", "keeps", "filesGone"].includes(x))) return null;
  if (!Number.isSafeInteger(o.base) || o.base < 0 || !o.idx || o.idx.n !== o.base + 1 || !box(o.idx, 4 * MAX_CT)) return null;
  const c = { base: o.base, idx: o.idx, keys: null, doc: o.keys, puts: o.puts || [], dels: o.dels || [], files: o.files || [], keeps: o.keeps || [], filesGone: o.filesGone || [] };
  if (o.keys !== undefined && !(c.keys = cleanKeys(o.keys))) return null;
  if (!Array.isArray(c.puts) || c.puts.length > 5000 || !ids(c.dels) || !ids(c.files) || !ids(c.keeps) || !ids(c.filesGone)) return null;
  if (!c.puts.every((p) => p && ID.test(p.id) && count(p.rev) && box(p, MAX_CT) && Object.keys(p).length === 4)) return null;
  if (!ids(c.puts.map((p) => p.id).concat(c.dels))) return null;
  return c;
}

/* ---- the store ---- */

/* rows as JSON values under D1's size for one value, so a restore of a thousand records is a handful of statements */
function chunks(rows) {
  const out = []; let now = [], size = 2;
  for (const r of rows) {
    const s = JSON.stringify(r);
    if (now.length && size + s.length + 1 > MAX_CHUNK) { out.push("[" + now.join(",") + "]"); now = []; size = 2; }
    now.push(s); size += s.length + 1;
  }
  if (now.length) out.push("[" + now.join(",") + "]");
  return out;
}
/* after a restore the bytes are in R2 and their rows are gone: one that is named and is there, in either bucket, gets its row again */
async function adopt(env, files) {
  const have = new Set((await env.DB.prepare("SELECT id FROM file WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(files)).all()).results.map((f) => f.id));
  const want = new Set(files.filter((x) => !have.has(x))), found = [];
  for (const bucket of [env.FILES, env.SECOND]) {
    for (let cursor; want.size;) {
      const l = await bucket.list({ prefix: "f/", cursor });
      for (const o of l.objects) { const id = o.key.slice(2); if (want.delete(id)) found.push({ id, size: o.size }); }
      if (!l.truncated) break;
      cursor = l.cursor;
    }
  }
  if (found.length) await env.DB.prepare("INSERT OR IGNORE INTO file (id, size, at, old_at) SELECT value ->> 'id', value ->> 'size', ?1, ?1 FROM json_each(?2)").bind(new Date().toISOString(), JSON.stringify(found)).run();
}
async function commit(env, c) {
  const db = env.DB, at = new Date().toISOString(), s = [];
  if (c.keeps.length) await adopt(env, c.keeps);
  s.push(db.prepare("INSERT INTO guard (ok) SELECT CASE WHEN COALESCE((SELECT MAX(n) FROM idx), 0) = ?1 THEN 1 END").bind(c.base));
  const gone = JSON.stringify(c.puts.map((p) => p.id).concat(c.dels));
  s.push(db.prepare("UPDATE rec SET old_at = ?1 WHERE old_at IS NULL AND id IN (SELECT value FROM json_each(?2))").bind(at, gone));
  for (const rows of chunks(c.puts)) {
    s.push(db.prepare("INSERT INTO rec (id, rev, iv, ct, at) SELECT value ->> 'id', value ->> 'rev', value ->> 'iv', value ->> 'ct', ?1 FROM json_each(?2)").bind(at, rows));
  }
  /* a file is kept once a record names it, and the count guards that every one named is there */
  if (c.files.length) {
    const list = JSON.stringify(c.files);
    s.push(db.prepare("INSERT INTO guard (ok) SELECT CASE WHEN (SELECT COUNT(*) FROM file WHERE id IN (SELECT value FROM json_each(?1))) = ?2 THEN 1 END").bind(list, c.files.length));
    s.push(db.prepare("UPDATE file SET old_at = NULL WHERE id IN (SELECT value FROM json_each(?1))").bind(list));
  }
  /* one a record already named is kept again, and its being gone does not stop the record */
  if (c.keeps.length) s.push(db.prepare("UPDATE file SET old_at = NULL WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(c.keeps)));
  if (c.filesGone.length) s.push(db.prepare("UPDATE file SET old_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))").bind(at, JSON.stringify(c.filesGone)));
  if (c.keys) {
    /* the ways in that were taken away go now, not in thirty days */
    s.push(db.prepare("INSERT INTO guard (ok) SELECT CASE WHEN COALESCE((SELECT MAX(kv) FROM keys), 0) < ?1 THEN 1 END").bind(c.keys.kv));
    s.push(db.prepare("INSERT INTO keys (kv, doc, at) VALUES (?1, ?2, ?3)").bind(c.keys.kv, c.doc, at));
    s.push(db.prepare("DELETE FROM keys WHERE kv < ?1").bind(c.keys.kv));
  }
  s.push(db.prepare("INSERT INTO idx (n, iv, ct, at) VALUES (?1, ?2, ?3, ?4)").bind(c.idx.n, c.idx.iv, c.idx.ct, at));
  s.push(db.prepare("DELETE FROM idx WHERE n < ?1").bind(c.idx.n));
  s.push(db.prepare("DELETE FROM guard"));
  try { await db.batch(s); return true; } catch (e) {
    if (/constraint failed/i.test(String(e && e.message))) return false;
    throw e;
  }
}
/** The vault as it stands, sealed: what the page opens, and what a copy of it is. */
export async function whole(env) {
  const [i, k, r] = await env.DB.batch([
    env.DB.prepare("SELECT n, iv, ct FROM idx ORDER BY n DESC LIMIT 1"),
    env.DB.prepare("SELECT doc FROM keys ORDER BY kv DESC LIMIT 1"),
    env.DB.prepare("SELECT id, rev, iv, ct FROM rec WHERE old_at IS NULL ORDER BY id"),
  ]);
  const idx = i.results[0] || null;
  return { app: "qr-vault", v: 1, at: new Date().toISOString(), n: idx ? idx.n : 0, keys: k.results[0] ? k.results[0].doc : null, idx, recs: r.results };
}
/* every file not yet there goes to the second bucket. One whose bytes are not in the first is passed over: it stops no other, and is said */
async function second(env, at) {
  const done = []; let lost = 0;
  for (const { id } of (await env.DB.prepare("SELECT id FROM file WHERE second_at IS NULL ORDER BY at LIMIT ?1").bind(A_NIGHT).all()).results) {
    if (!(await env.SECOND.head("f/" + id))) {
      const o = await env.FILES.get("f/" + id);
      if (!o) { lost++; continue; }
      await env.SECOND.put("f/" + id, o.body);
    }
    done.push(id);
  }
  if (done.length) await env.DB.prepare("UPDATE file SET second_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))").bind(at, JSON.stringify(done)).run();
  return (done.length ? ", " + done.length + " files" : "") + (lost ? ", " + lost + " files not found" : "");
}
/** Every night: a sealed copy to both buckets and each new file to the second, then what is past its days goes. The copies come first, and one that fails
 *  stops the clearing. */
export async function nightly(env, now) {
  const v = await whole(env);
  if (!v.n) return "nothing to copy";
  const day = now.toISOString().slice(0, 10), past = (d) => new Date(now.getTime() - d * 86400000).toISOString(), both = [env.FILES, env.SECOND], text = JSON.stringify(v);
  for (const bucket of both) await bucket.put("copy/" + day + ".json", text, { customMetadata: { n: String(v.n), recs: String(v.recs.length) } });
  const files = await second(env, now.toISOString());
  for (const bucket of both) {
    const old = await bucket.list({ prefix: "copy/", limit: 1000 }), drop = old.objects.map((o) => o.key).filter((k) => k < "copy/" + past(COPY_DAYS).slice(0, 10));
    if (drop.length) await bucket.delete(drop);
  }
  await env.DB.prepare("DELETE FROM rec WHERE old_at < ?1").bind(past(HELD_DAYS)).run();
  const gone = (await env.DB.prepare("SELECT id FROM file WHERE old_at < ?1 LIMIT 500").bind(past(FILE_DAYS)).all()).results.map((f) => f.id);
  if (gone.length) {
    for (const bucket of both) await bucket.delete(gone.map((id) => "f/" + id));
    await env.DB.prepare("DELETE FROM file WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(gone)).run();
  }
  return "copied " + v.recs.length + files;
}

/* ---- the routes ---- */

async function body(request, max) {
  if (Number(request.headers.get("content-length") || 0) > max) return null;
  const t = await request.text();
  if (t.length > max) return null;
  try { return JSON.parse(t); } catch (e) { return null; }
}
const either = async (env, key) => (await env.FILES.get(key)) || env.SECOND.get(key);
async function api(request, env, url) {
  const p = url.pathname.slice(4), m = request.method;
  if (m !== "GET" && !ownPage(request, url)) return refuse(403, "not from this page");
  if (p === "/vault" && m === "GET") return json(await whole(env));
  if (p === "/commit" && m === "POST") {
    const c = cleanCommit(await body(request, MAX_JSON));
    if (!c) return refuse(400, "shape");
    /* the first commit makes the vault, so it must bring the ways in; one that follows may not be about another vault */
    if (c.base === 0 && !c.keys) return refuse(400, "no keys");
    if (c.base > 0 && c.keys) {
      const now = await env.DB.prepare("SELECT doc FROM keys ORDER BY kv DESC LIMIT 1").first();
      if (!now || JSON.parse(now.doc).vault !== c.keys.vault) return refuse(409, "moved");
    }
    return (await commit(env, c)) ? json({ ok: true, n: c.idx.n }) : refuse(409, "moved");
  }
  if (p === "/history" && m === "GET") {
    /* the last version of everything deleted, always; then the newest 200 others, so a day of small changes hides no deletion */
    const [gone, was] = await env.DB.batch([
      env.DB.prepare("SELECT id, rev, iv, ct, at, old_at, 1 AS gone FROM rec r WHERE rev = (SELECT MAX(rev) FROM rec WHERE id = r.id) AND old_at IS NOT NULL ORDER BY old_at DESC LIMIT 1000"),
      env.DB.prepare("SELECT id, rev, iv, ct, at, old_at, 0 AS gone FROM rec r WHERE old_at IS NOT NULL AND rev < (SELECT MAX(rev) FROM rec WHERE id = r.id) ORDER BY old_at DESC LIMIT 200"),
    ]);
    return json({ rows: gone.results.concat(was.results) });
  }
  if (p === "/copies" && m === "GET") {
    const [l, m] = await Promise.all([env.FILES, env.SECOND].map((b) => b.list({ prefix: "copy/", limit: 1000, include: ["customMetadata"] }))), had = new Set(l.objects.map((o) => o.key));
    return json({ copies: l.objects.concat(m.objects.filter((o) => !had.has(o.key))).sort((a, b) => (a.key < b.key ? -1 : 1)).map((o) => ({ day: o.key.slice(5, 15), size: o.size, recs: Number((o.customMetadata || {}).recs || 0) })).reverse() });
  }
  if (p.startsWith("/copies/") && m === "GET") {
    const o = COPY.test(p.slice(8)) ? await either(env, "copy/" + p.slice(8) + ".json") : null;
    return o ? json(await o.text()) : refuse(404, "no such copy");
  }
  if (p === "/files" && m === "GET") return json({ files: (await env.DB.prepare("SELECT id, size, second_at IS NOT NULL AS second FROM file WHERE old_at IS NULL ORDER BY id").all()).results });
  if (p.startsWith("/file/") && ID.test(p.slice(6))) {
    const id = p.slice(6);
    if (m === "GET") {
      const o = url.searchParams.has("second") ? await env.SECOND.get("f/" + id) : await either(env, "f/" + id);
      return o ? new Response(o.body, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", ...SECURITY } }) : refuse(404, "no such file");
    }
    if (m === "PUT") {
      if (Number(request.headers.get("content-length") || 0) > MAX_FILE) return refuse(413, "too large");
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_FILE) return refuse(413, "too large");
      if (bytes.byteLength < 29) return refuse(400, "shape");
      /* the row first, and only once: an id is never written over. One whose bytes are in neither bucket may be brought back */
      const at = new Date().toISOString();
      try { await env.DB.prepare("INSERT INTO file (id, size, at, old_at) VALUES (?1, ?2, ?3, ?3)").bind(id, bytes.byteLength, at).run(); }
      catch (e) {
        /* only "this id is taken" is answered here: any other fault is the store's, told as one, and no bytes are put without their row */
        if (!/constraint failed/i.test(String(e && e.message))) throw e;
        if ((await env.FILES.head("f/" + id)) || (await env.SECOND.head("f/" + id))) return refuse(409, "exists");
      }
      await env.FILES.put("f/" + id, bytes);
      return json({ ok: true });
    }
  }
  return refuse(404, "no such route");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!(await identity(request, env))) {
      return url.pathname.startsWith("/api/") ? refuse(401, "not signed in")
        : page("Sign in through Cloudflare Access to open the vault. If you are signed in and still see this, its Access application or its settings are missing.", 401);
    }
    if (url.pathname.startsWith("/api/")) {
      try { return await api(request, env, url); }
      catch (e) { console.error("api", url.pathname.split("/")[2], e && e.message); return refuse(500, "store"); }
    }
    if (request.method !== "GET" && request.method !== "HEAD") return text("This page is read only.", 405);
    const up = await env.ASSETS.fetch(request), headers = new Headers(up.headers);
    for (const [k, v] of Object.entries(SECURITY)) headers.set(k, v);
    headers.set("cache-control", "private, no-cache");
    return new Response(up.body, { status: up.status, headers });
  },
  async scheduled(event, env) { console.log("nightly:", await nightly(env, new Date(event.scheduledTime))); },
};
export { SECURITY, cleanCommit };
