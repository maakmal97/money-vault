/* store.js: the open vault in this page's memory, and its road to the Worker.
 *
 * Plain data lives in `S` and nowhere else: never in localStorage, never in a cache, never in an address. What this device
 * keeps between visits is one line per vault, the number and digest of the newest index it has seen, so an older copy served
 * back is noticed. lock() drops every key and every record. */
import * as C from "./crypto.js?v=be1ecb2d3b59";
import { pack, unpack } from "./backup.js?v=be1ecb2d3b59";

export class Fault extends Error { constructor(code, detail) { super(code); this.code = code; this.detail = detail; } }

/* ---- the road ---- */

async function call(path, opts) {
  let r;
  try { r = await fetch("/api" + path, { redirect: "manual", cache: "no-store", credentials: "same-origin", ...(opts || {}) }); }
  catch (e) { throw new Fault("offline"); }
  if (r.type === "opaqueredirect" || r.status === 401) throw new Fault("signedout");
  if (r.status === 409) throw new Fault("moved");
  if (!r.ok) throw new Fault("refused", r.status);
  return r;
}
const read = async (path) => (await call(path)).json();
const write = (path, method, body, type) => call(path, { method, body, headers: { "content-type": type, "x-vault": "1" } });

/* ---- what this device has seen ---- */

const SEEN = "qv:seen";
function seen(vault) { try { return JSON.parse(localStorage.getItem(SEEN) || "{}")[vault] || null; } catch (e) { return null; } }
function remember(vault, n, h) {
  try { const all = JSON.parse(localStorage.getItem(SEEN) || "{}"); all[vault] = { n, h }; localStorage.setItem(SEEN, JSON.stringify(all)); } catch (e) { /* a private window keeps nothing: the check is only as old as this page */ }
}

/* ---- the state ---- */

const S = { v: null, n: 0, keys: null, keysText: "", recs: new Map(), stale: null };
const doubts = new Set();  /* the seals of writes whose answers never came: one that is found standing was this page's own */
let sealedCopy = null;    /* what was fetched, still sealed: the lock screen stands on it */

export const isOpen = () => !!S.v;
export const ways = (kind) => (sealedCopy && sealedCopy.keysDoc ? sealedCopy.keysDoc.wraps : []).filter((w) => !kind || w.kind === kind);
export const all = (kind) => [...S.recs.values()].filter((r) => r.kind === kind);
export const get = (id) => S.recs.get(id) || null;
export const one = (kind) => all(kind)[0] || null;

function take(raw) {
  if (!raw || raw.app !== "qr-vault" || raw.v !== 1) throw new Fault("shape");
  raw.keysDoc = raw.keys ? JSON.parse(raw.keys) : null;
  return raw;
}
/** Fetch the vault, sealed. Answers whether there is one. */
export async function fetchSealed() { sealedCopy = take(await read("/vault")); return sealedCopy.n > 0; }

/** The vault key out of a copy with one secret, or null where it does not open. */
export async function rawFrom(copy, kind, secret, id) {
  const doc = copy.keysDoc;
  for (const w of doc.wraps.filter((x) => x.kind === kind && (!id || x.id === id))) {
    const raw = await C.unwrap(doc.vault, w, secret);
    if (!raw) continue;
    if ((await C.checkOf(doc.vault, raw)) !== doc.check) { raw.fill(0); throw new Fault("tampered", "keys"); }
    return raw;
  }
  return null;
}
export const rawKey = (kind, secret, id) => rawFrom(sealedCopy, kind, secret, id);

/** Every record of a copy, opened and held against its sealed index: nothing missing, nothing extra, nothing older. */
export async function openCopy(copy, raw) {
  const v = await C.openVault(copy.keysDoc.vault, raw);
  let index;
  try { index = await C.openIndex(v, copy.idx); } catch (e) { throw new Fault("tampered", "index"); }
  if (index.n !== copy.n || index.kh !== await C.digest(copy.keys)) throw new Fault("tampered", "keys");
  const want = Object.keys(index.recs);
  if (want.length !== copy.recs.length || copy.recs.some((r) => index.recs[r.id] !== r.rev)) throw new Fault("tampered", "records");
  const recs = new Map();
  try { for (const r of await Promise.all(copy.recs.map((r) => C.openRecord(v, r)))) recs.set(r.id, r); } catch (e) { throw new Fault("tampered", "records"); }
  return { v, recs };
}
/** Open the vault that was fetched. An older copy than this device has seen is opened and flagged, never passed over in silence. */
export async function unlock(raw) {
  const copy = sealedCopy, { v, recs } = await openCopy(copy, raw);
  const h = await C.digest(copy.idx.iv + copy.idx.ct), had = seen(v.vault);
  S.stale = had && (had.n > copy.n || (had.n === copy.n && had.h !== h)) ? { had: had.n, got: copy.n } : null;
  if (!S.stale) remember(v.vault, copy.n, h);
  Object.assign(S, { v, n: copy.n, keys: copy.keysDoc, keysText: copy.keys, recs });
}
export const stale = () => S.stale;
/** He has read the warning and takes this copy as the one that stands. */
export async function acceptStale() { const c = sealedCopy; remember(S.v.vault, c.n, await C.digest(c.idx.iv + c.idx.ct)); S.stale = null; }

export function lock() { Object.assign(S, { v: null, n: 0, keys: null, keysText: "", recs: new Map(), stale: null }); }

/* ---- writes ---- */

let line = Promise.resolve();
/** One write after another, in the order they were asked for. */
export function save(change) { const p = line.then(() => commit(change)); line = p.catch(() => {}); return p; }

/* did a write whose answer was lost land after all? true, false, or null where nobody can say: an earlier one of the same kind standing
 * in its place is no "false", since what it wrote is there */
async function landed(iv) { try { const now = await read("/vault"), at = now.idx && now.idx.iv; return at === iv || (doubts.has(at) ? null : false); } catch (e) { return null; } }
/* the store as another copy of it says it stands, held in place of what was */
async function hold(v, fresh, recs) {
  sealedCopy = fresh;
  Object.assign(S, { n: fresh.n, keys: fresh.keysDoc, keysText: fresh.keys, recs });
  remember(v.vault, fresh.n, await C.digest(fresh.idx.iv + fresh.idx.ct));
}
const revOf = (recs, id) => (recs.get(id) || { rev: 0 }).rev;

/* change: {puts: [{id?, kind, data, on?}], dels: [id], files: [id], keeps: [id], filesGone: [id], keys: (the ways in that stand) => doc}
 * `on` is the revision a form was opened on: where another stands now, the write is a clash and not a silent overwrite.
 * A record's revision is the number of the write that made it, so no two versions of it, deleted ones included, share one. */
async function commit(change, again) {
  if (!S.v) throw new Fault("locked");
  const v = S.v, puts = (change.puts || []).map((p) => ({ ...p, id: p.id || C.newId() })), dels = change.dels || [];
  for (const p of puts) if (p.on !== undefined && p.on !== revOf(S.recs, p.id)) throw new Fault("clash");
  const next = new Map(S.recs), sealed = [], rev = S.n + 1;
  for (const p of puts) {
    sealed.push(await C.sealRecord(v, p.id, rev, p.kind, p.data));
    next.set(p.id, { id: p.id, rev, kind: p.kind, data: p.data });
  }
  for (const id of dels) next.delete(id);
  const keysDoc = change.keys ? change.keys(S.keys) : S.keys, keysText = change.keys ? JSON.stringify(keysDoc) : S.keysText, keysWere = S.keysText;
  const idx = await C.sealIndex(v, { n: S.n + 1, kh: await C.digest(keysText), at: new Date().toISOString(),
    recs: Object.fromEntries([...next.values()].map((r) => [r.id, r.rev])) });
  const body = { base: S.n, idx, puts: sealed, dels, files: change.files || [], keeps: change.keeps || [], filesGone: change.filesGone || [] };
  if (change.keys) body.keys = keysText;
  try { await write("/commit", "POST", JSON.stringify(body), "application/json"); } catch (e) {
    if (e.code === "offline" || e.code === "refused") {
      /* the answer was lost, which says nothing of the write: the store is asked whether it stands */
      const stands = await landed(idx.iv);
      if (stands === null) { doubts.add(idx.iv); throw new Fault("unsure"); }
      if (!stands) throw e;
    } else if (e.code !== "moved" || again) throw e;
    else {
      /* another device wrote first. Read what it wrote; where it did not touch the same record, write this again on top of it. */
      const before = new Map([...puts.map((p) => p.id), ...dels].map((id) => [id, revOf(S.recs, id)]));
      const fresh = take(await read("/vault"));
      if (S.v !== v) throw new Fault("locked");
      if (fresh.n === S.n && fresh.idx && sealedCopy.idx.iv === fresh.idx.iv) throw new Fault("refused");   /* nobody wrote: it was the write itself */
      const opened = await reopen(fresh, v), mine = doubts.has(fresh.idx.iv);
      if (S.v !== v) throw new Fault("locked");
      await hold(v, fresh, opened);
      if (S.v !== v) throw new Fault("locked");
      if (change.keys && !mine && fresh.keys !== keysWere) throw e;     /* the ways in were changed elsewhere: he is asked again */
      if (!mine) for (const [id, r] of before) if (revOf(opened, id) !== r) throw new Fault("clash");
      return commit({ ...change, puts: puts.map(({ on, ...p }) => p) }, true);
    }
  }
  if (S.v !== v) return puts.map((p) => p.id);     /* locked while it was on its way: it landed, and nothing is held here */
  const kept = new Map(sealedCopy.recs.map((r) => [r.id, r]));
  for (const r of sealed) kept.set(r.id, r);
  for (const id of dels) kept.delete(id);
  sealedCopy = { ...sealedCopy, n: idx.n, idx, keys: keysText, keysDoc, recs: [...kept.values()] };
  Object.assign(S, { n: idx.n, keys: sealedCopy.keysDoc, keysText, recs: next });
  remember(v.vault, idx.n, await C.digest(idx.iv + idx.ct));
  return puts.map((p) => p.id);
}
/* a newer copy, opened with the keys already held. It must be newer: one that is not is a rollback. */
async function reopen(copy, v) {
  if (!copy.keysDoc || copy.keysDoc.vault !== v.vault || copy.n <= S.n) throw new Fault("tampered", "index");
  let index;
  try { index = await C.openIndex(v, copy.idx); } catch (e) { throw new Fault("tampered", "index"); }
  if (index.kh !== await C.digest(copy.keys) || Object.keys(index.recs).length !== copy.recs.length || copy.recs.some((r) => index.recs[r.id] !== r.rev)) throw new Fault("tampered", "records");
  try { return new Map((await Promise.all(copy.recs.map((r) => C.openRecord(v, r)))).map((r) => [r.id, r])); } catch (e) { throw new Fault("tampered", "records"); }
}
/** Another device may have written since: read it, when nothing here waits. Answers whether anything moved. */
export async function refresh() {
  if (!S.v) return false;
  const v = S.v, n = S.n, fresh = take(await read("/vault"));
  if (S.v !== v || S.n !== n) return false;
  if (fresh.n === n) return false;
  const recs = await reopen(fresh, v);
  if (S.v !== v || S.n !== n) return false;
  await hold(v, fresh, recs);
  return true;
}

/* ---- the making of a vault, and its bringing back ---- */

/** A new vault with its two first ways in. */
export async function create(words, paper) {
  const raw = C.random(32), vault = C.newId();
  const doc = { v: 1, vault, kv: 1, check: await C.checkOf(vault, raw), wraps: [await C.wrap(vault, raw, "pass", words), await C.wrap(vault, raw, "paper", paper)] };
  try { await found(doc, raw, new Map()); } finally { raw.fill(0); }   /* wiped though the first write fails, as setWay wipes its own */
}
/** A sealed copy put back: where there is no vault, or over the one that stands, its records or index damaged or not (its keys document must be there, to say whose it is). The copy is opened and
 *  checked whole first. What it replaces is kept thirty days as any change is. `files` are a backup's own, sealed: each is opened to be sure
 *  of it and put back before the record that names it. Answers {records, files, missing: the statements whose file is nowhere}. */
export async function restore(copy, raw, files = new Map(), say = () => {}) {
  const { v, recs } = await openCopy(copy, raw), now = take(await read("/vault"));
  let doc = copy.keysDoc;
  if (now.n) {
    if (!now.keysDoc || now.keysDoc.vault !== doc.vault) throw new Fault("other");
    /* the ways in that stand are the newer ones, and stay where the vault's own seal vouches for them */
    try { if ((await C.openIndex(await C.openVault(doc.vault, raw), now.idx)).kh === await C.digest(now.keys)) doc = now.keysDoc; } catch (e) { /* they are not vouched for: the copy's */ }
  }
  const named = [...recs.values()].filter((r) => r.data.file && r.data.file.id), back = named.filter((r) => files.has(r.data.file.id)); let at = 0;
  for (const r of back) {
    say(++at, back.length);
    const id = r.data.file.id, bytes = new Uint8Array(await files.get(id).arrayBuffer());
    try { await C.openFile(v, id, bytes); } catch (e) { continue; }      /* not what was sealed under that name: it is not put back, and is told as missing */
    try { await write("/file/" + id, "PUT", bytes, "application/octet-stream"); } catch (e) { if (e.code !== "moved") throw e; }      /* it is there already */
  }
  await found({ ...doc, kv: Math.max(copy.keysDoc.kv, now.keysDoc ? now.keysDoc.kv : 0) + 1 }, raw, recs, now);
  const there = new Set((await stored()).map((f) => f.id));
  return { records: recs.size, files: named.filter((r) => there.has(r.data.file.id)).length, missing: named.filter((r) => !there.has(r.data.file.id)) };
}
async function found(doc, raw, recs, over = { n: 0, recs: [] }) {
  const v = await C.openVault(doc.vault, raw), text = JSON.stringify(doc), puts = [], n = over.n + 1;
  for (const r of recs.values()) puts.push(await C.sealRecord(v, r.id, n, r.kind, r.data));
  const had = !over.n && seen(doc.vault), dels = over.recs.map((r) => r.id).filter((id) => !recs.has(id)), keeps = [...recs.values()].map((r) => r.data.file && r.data.file.id).filter(Boolean);
  const idx = await C.sealIndex(v, { n, kh: await C.digest(text), at: new Date().toISOString(), recs: Object.fromEntries(puts.map((p) => [p.id, p.rev])) });
  try { await write("/commit", "POST", JSON.stringify({ base: over.n, idx, keys: text, puts, dels, keeps }), "application/json"); } catch (e) {
    const stands = e.code === "offline" || e.code === "refused" ? await landed(idx.iv) : false;
    if (!stands) throw stands === null ? new Fault("unsure") : e;
  }
  if (had) { try { localStorage.removeItem(SEEN); } catch (e) { /* nothing kept */ } }   /* a vault brought back starts its count again */
  await fetchSealed();
  await unlock(raw);
}
/* a copy he chose says whose it is by its ways in: one without them is no copy of a vault (what is fetched may have none: an empty store) */
export const readCopy = (text) => { try { const c = take(JSON.parse(text)); if (!c.keysDoc || !Array.isArray(c.keysDoc.wraps)) throw new Fault("shape"); return c; } catch (e) { throw new Fault("shape"); } };
/** A file he chose: a backup, or a copy of the records alone, as every one saved before 1.2.0 is. {copy, files}. */
export async function readBackup(blob) {
  const got = await unpack(blob);
  if (got === "cut" || got === "newer") throw new Fault(got);
  return got === "none" ? { copy: readCopy(await blob.text()), files: new Map() } : { copy: readCopy(got.copy), files: got.files };
}
/** The whole vault in one sealed file: {blob, records, files, missing: the statements whose file could not be had}. Each file is opened once on the
 *  way, so a backup never holds one that would not open. */
export async function backup(say = () => {}) {
  let text = "", tries = 0;
  do { await refresh(); if (!S.v) throw new Fault("locked"); text = await copyNow(); if (++tries > 4) throw new Fault("moved"); } while (JSON.parse(text).n !== S.n);
  const v = S.v, named = [...S.recs.values()].filter((r) => r.data.file && r.data.file.id), files = [], missing = []; let at = 0;
  for (const r of named) {
    say(++at, named.length);
    try { files.push([r.data.file.id, (await fileOf(v, r.data.file.id)).sealed]); } catch (e) { if (!["refused", "tampered"].includes(e.code)) throw e; missing.push(r); }
    if (S.v !== v) throw new Fault("locked");
  }
  return { blob: pack(text, files), records: S.recs.size, files: files.length, missing };
}
/** What the store says of the files it keeps: [{id, size, second}]. */
export const stored = async () => (await read("/files")).files;
export const copies = async () => (await read("/copies")).copies;
export const nightCopy = async (day) => (await call("/copies/" + day)).text();
export const copyNow = async () => (await call("/vault")).text();

/** What was replaced or deleted in the last 30 days, opened. */
export async function history() {
  const v = S.v, out = [];
  for (const r of (await read("/history")).rows) {
    try { out.push({ ...(await C.openRecord(v, r)), old: r.old_at, gone: !!r.gone }); } catch (e) { /* a row this vault did not seal is not shown */ }
  }
  return out;
}
/** An earlier version put back, over whatever stands (`on`, the revision that stood when he chose it) or where nothing does. */
export function putBack(row, on) {
  const file = row.data.file && row.data.file.id;
  return save({ puts: [{ id: row.id, kind: row.kind, data: row.data, on }], keeps: file ? [file] : [] });
}

/* ---- the ways in, changed ---- */

/** One way in added or changed. `raw` is asked for again each time. It is copied before anything is waited for, since whoever holds it
 *  may wipe it meanwhile; and the new way must open to this vault's own key before it may stand in for an old one. */
export async function setWay(raw, kind, secret, more) {
  if (!S.v) throw new Fault("locked");
  const own = raw.slice(), told = typeof secret === "string" ? secret : secret.slice(), vault = S.v.vault, check = S.keys.check;
  try {
    const w = await C.wrap(vault, own, kind, told, more), back = await C.unwrap(vault, w, told);
    if (!back || (await C.checkOf(vault, back)) !== check) throw new Fault("tampered", "way");
    back.fill(0);
    if (!S.v) throw new Fault("locked");
    await save({ keys: (now) => ({ ...now, kv: now.kv + 1, wraps: now.wraps.filter((x) => (kind === "passkey" ? x.cred !== w.cred : x.kind !== kind)).concat(w) }) });
  } finally { own.fill(0); if (typeof told !== "string") told.fill(0); }
}
export const dropWay = (id) => save({ keys: (now) => ({ ...now, kv: now.kv + 1, wraps: now.wraps.filter((w) => w.id !== id || w.kind !== "passkey") }) });

/* ---- files ---- */

export async function putFile(bytes) {
  const id = C.newId();
  await write("/file/" + id, "PUT", await C.sealFile(S.v, id, bytes), "application/octet-stream");
  return id;
}
/* a file as it is stored, and opened. Where the first copy does not open to what was sealed, the second is asked for */
async function fileOf(v, id) {
  for (const second of ["", "?second=1"]) {
    let sealed;
    try { sealed = new Uint8Array(await (await call("/file/" + id + second)).arrayBuffer()); } catch (e) { if (second && e.code === "refused") break; throw e; }
    if (S.v !== v) throw new Fault("locked");
    try { return { sealed, bytes: await C.openFile(v, id, sealed) }; } catch (e) { /* the other */ }
  }
  throw new Fault("tampered", "file");
}
export async function getFile(id) {
  const v = S.v, { bytes } = await fileOf(v, id);
  if (S.v !== v) throw new Fault("locked");
  return bytes;
}

/* ---- a draft kept over a lock: sealed while the vault is shut, in this page's memory only ---- */
export async function sealDraft(o) { return S.v ? C.sealRecord(S.v, "draft", 1, "draft", o) : null; }
export async function openDraft(box) { try { return (await C.openRecord(S.v, box)).data; } catch (e) { return null; } }
