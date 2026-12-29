/* crypto.js: the vault's seals. Everything secret is sealed and opened here, on the device, and nowhere else.
 *
 * One random 256-bit vault key. It is never stored as it is: only wrapped, once for each way in (the passphrase, stretched
 * at least 600,000 times; the paper key, 256 random bits; each passkey, by the secret its PRF gives after Face ID). From it
 * HKDF derives one key each for the records, the index and the files, and those are held as keys that cannot be read out.
 *
 * Every seal is AES-GCM with a fresh IV, and binds what it is: a record its vault, id and revision, the index its vault and
 * number, a file its vault and id, a wrap its vault, id, kind and stretches. A sealed thing put in another's place does not
 * open. What kind a record is (an account, a card) is inside the seal, and a record is padded, so the server holds only ids,
 * revisions, times and rough sizes.
 *
 * Reads nothing but globalThis.crypto, atob, btoa and the text coders, and imports nothing, so the suite runs these very lines. */
const wc = globalThis.crypto;
const te = new TextEncoder(), td = new TextDecoder("utf-8", { fatal: true });

export const FORMAT = 1;
export const STRETCH = 600000;      /* PBKDF2-HMAC-SHA-256; a wrap that asks for fewer is refused */
export const STRETCH_MAX = 5000000; /* and one that asks for so many that the phone would hang */
export const PAD = 512;

export function b64e(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64d(s) {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
export const random = (n) => wc.getRandomValues(new Uint8Array(n));
export const newId = () => hex(random(16));
export async function digest(text) { return hex(new Uint8Array(await wc.subtle.digest("SHA-256", te.encode(text)))); }

const aad = (...parts) => te.encode(["qv" + FORMAT, ...parts].join("|"));

async function seal(key, bytes, bound) {
  const iv = random(12);
  const ct = await wc.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound }, key, bytes);
  return { iv: b64e(iv), ct: b64e(new Uint8Array(ct)) };
}
async function open(key, box, bound) {
  return new Uint8Array(await wc.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv), additionalData: bound }, key, b64d(box.ct)));
}
async function hkdf(bytes, info) {
  const k = await wc.subtle.importKey("raw", bytes, "HKDF", false, ["deriveKey"]);
  return wc.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode("qv" + FORMAT + " " + info) },
    k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/* ---- the passphrase and the paper key ---- */

/** The words as they are meant: small letters, one space between. A phone's capital or a doubled space opens as well. */
export const cleanWords = (s) => String(s || "").normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean).join(" ");

/** n words off a list, each as likely as any other: a draw past the last whole multiple of the list is thrown away. */
export function drawWords(list, n) {
  const out = [], top = Math.floor(65536 / list.length) * list.length;
  while (out.length < n) {
    const [r] = wc.getRandomValues(new Uint16Array(1));
    if (r < top) out.push(list[r % list.length]);
  }
  return out;
}

/* Crockford's 32 letters: no I, L, O or U, so a letter written by hand is not read as a figure */
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
async function paperCheck(bytes) {
  const h = new Uint8Array(await wc.subtle.digest("SHA-256", bytes));
  const v = (h[0] << 12) | (h[1] << 4) | (h[2] >> 4);
  return B32[(v >> 15) & 31] + B32[(v >> 10) & 31] + B32[(v >> 5) & 31] + B32[v & 31];
}
/** 256 bits as 14 groups of 4: 52 characters of key and 4 that check the copying. */
export async function paperText(bytes) {
  let out = "", acc = 0, bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += B32[(acc >> bits) & 31]; acc &= (1 << bits) - 1; }
  }
  if (bits) out += B32[(acc << (5 - bits)) & 31];
  return (out + await paperCheck(bytes)).match(/.{4}/g).join(" ");
}
/** The key a hand has typed back, or null: the last four characters say whether the rest was copied right. */
export async function paperBytes(text) {
  const s = String(text || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.length !== 56) return null;
  const out = new Uint8Array(32);
  let acc = 0, bits = 0, at = 0;
  for (const c of s.slice(0, 52)) {
    const v = B32.indexOf(c);
    if (v < 0) return null;
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) { bits -= 8; if (at < 32) out[at++] = (acc >> bits) & 255; acc &= (1 << bits) - 1; }
  }
  return acc === 0 && (await paperCheck(out)) === s.slice(52) ? out : null;
}

/* ---- the ways in ---- */

async function stretched(words, salt, iter) {
  if (!Number.isInteger(iter) || iter < STRETCH || iter > STRETCH_MAX) throw new Error("stretch");
  const k = await wc.subtle.importKey("raw", te.encode(cleanWords(words)), "PBKDF2", false, ["deriveKey"]);
  return wc.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64d(salt), iterations: iter },
    k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/* what turns a secret into the key that wraps, by kind */
const wrapper = {
  pass: (w, secret) => stretched(secret, w.salt, w.iter),
  paper: (w, secret) => hkdf(secret, "paper"),
  passkey: (w, secret) => hkdf(secret, (w.by === "id" ? "passkey id " : "passkey ") + w.cred),
};
const wrapBound = (vault, w) => aad("wrap", vault, w.id, w.kind, w.iter || 0, w.cred || "");

/** One way in, made: `secret` is the words, or 32 bytes. `more` is what the page needs to ask again (a passkey's id and salt). */
export async function wrap(vault, raw, kind, secret, more) {
  const w = { id: newId(), kind, at: new Date().toISOString(), ...(more || {}) };
  if (kind === "pass") { w.salt = b64e(random(16)); w.iter = STRETCH; }
  return { ...w, ...(await seal(await wrapper[kind](w, secret), raw, wrapBound(vault, w))) };
}
/** The vault key out of one wrap, or null where the secret is not the one it was made with. */
export async function unwrap(vault, w, secret) {
  const key = await wrapper[w.kind](w, secret);
  try { return await open(key, w, wrapBound(vault, w)); } catch (e) { return null; }
}

/* ---- an open vault ---- */

/** The keys an open vault works with. None of them can be read out of the browser again; `raw` is the caller's to drop. */
export async function openVault(vault, raw) {
  return { vault, rec: await hkdf(raw, "records"), idx: await hkdf(raw, "index"), file: await hkdf(raw, "files") };
}
/** A value every wrap must lead to, so a wrap that opens to another key is caught before anything is read with it. */
export async function checkOf(vault, raw) {
  const k = await wc.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  const bits = await wc.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: aad("check", vault) }, k, 128);
  return hex(new Uint8Array(bits));
}

export async function sealRecord(v, id, rev, kind, data) {
  let text = JSON.stringify({ k: kind, d: data });
  const size = te.encode(text).length;
  text += " ".repeat((PAD - (size % PAD)) % PAD);
  return { id, rev, ...(await seal(v.rec, te.encode(text), aad("rec", v.vault, id, rev))) };
}
export async function openRecord(v, row) {
  const o = JSON.parse(td.decode(await open(v.rec, row, aad("rec", v.vault, row.id, row.rev))));
  return { id: row.id, rev: row.rev, kind: o.k, data: o.d };
}
export async function sealIndex(v, body) {
  return { n: body.n, ...(await seal(v.idx, te.encode(JSON.stringify(body)), aad("idx", v.vault, body.n))) };
}
export async function openIndex(v, row) {
  const body = JSON.parse(td.decode(await open(v.idx, row, aad("idx", v.vault, row.n))));
  if (body.n !== row.n) throw new Error("index");
  return body;
}
/** A file as it is stored: 12 bytes of IV, then the sealed bytes. */
export async function sealFile(v, id, bytes) {
  const iv = random(12);
  const ct = new Uint8Array(await wc.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad("file", v.vault, id) }, v.file, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
export async function openFile(v, id, sealed) {
  return new Uint8Array(await wc.subtle.decrypt({ name: "AES-GCM", iv: sealed.subarray(0, 12), additionalData: aad("file", v.vault, id) },
    v.file, sealed.subarray(12)));
}
