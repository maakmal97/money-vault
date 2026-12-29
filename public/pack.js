/* pack.js: one file of records gathered elsewhere (his mail, by Claude), read and made fit before anything of it is shown. A pack is not
 * sealed and is not trusted: each record is built again from the fields the vault has, and a value that does not stand is left out or asked.
 *
 *   "QVP1", the length of the head (4 bytes, big end first), the head as JSON, then each file's bytes
 *   head: {app, kind, v, made, items: [{ref, kind, data, why, tail, out}], files: [{name, bytes}], pdfs: [{file, owner: ref, date}]}
 *  `tail` is the last figures of a number that is not known whole; `out` leaves the item out until he says otherwise
 *
 * No page and no store here, so the suite runs these very lines. */
import * as M from "./model.js?v=6e683a281572";

const MAGIC = "QVP1", te = new TextEncoder(), td = new TextDecoder("utf-8", { fatal: true }), MOST = 19 * 1024 * 1024, KINDS = ["account", "card", "loan"];
export function make({ made, items, pdfs = [] }, files = []) {
  const head = te.encode(JSON.stringify({ app: "qr-vault", kind: "pack", v: 1, made, items, files: files.map((f) => ({ name: f.name, bytes: f.bytes.length })), pdfs })), size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, head.length);
  return new Blob([te.encode(MAGIC), size, head, ...files.map((f) => f.bytes)], { type: "application/octet-stream" });
}
/** {made, items, pdfs}, or a word for what is wrong: "none" (no pack), "cut" (not all of it is there), "newer". */
export async function open(blob, today) {
  const bytes = async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer()), first = await bytes(0, 8);
  if (first.length < 8 || String.fromCharCode(...first.subarray(0, 4)) !== MAGIC) return "none";
  const n = new DataView(first.buffer).getUint32(4); let head;
  if (8 + n > blob.size) return "cut";
  try { head = JSON.parse(td.decode(await bytes(8, 8 + n))); } catch (e) { return "none"; }
  if (!head || head.app !== "qr-vault" || head.kind !== "pack" || !Array.isArray(head.items) || !Array.isArray(head.files) || !Array.isArray(head.pdfs)) return "none";
  if (head.v !== 1) return "newer";
  let at = 8 + n; const files = [], names = new Set();
  for (const f of head.files) {
    if (!f || !Number.isSafeInteger(f.bytes) || f.bytes < 0) return "none";
    /* two files of one name are told apart, or the second would seem to be in once the first was */
    const base = (line(f.name, 100) || "statement").replace(/\.pdf$/i, ""); let name = base + ".pdf";
    for (let k = 2; names.has(name); k++) name = base + " (" + k + ").pdf";
    names.add(name); files.push({ name, blob: blob.slice(at, at + f.bytes, "application/pdf"), size: f.bytes }); at += f.bytes;
  }
  if (at !== blob.size) return "cut";
  const items = head.items.map((x) => tidy(x, today)).filter(Boolean), refs = new Set(items.map((x) => x.ref)), pdfs = [];
  for (const p of head.pdfs) {
    const f = p && files[p.file];
    if (!f || f.size > MOST || String.fromCharCode(...new Uint8Array(await f.blob.slice(0, 4).arrayBuffer())) !== "%PDF") continue;
    pdfs.push({ name: f.name, blob: f.blob, size: f.size, owner: refs.has(p.owner) ? p.owner : null, date: M.isDay(p.date) ? p.date : "" });
  }
  return { made: M.isDay(head.made) ? head.made : "", items, pdfs, dropped: head.items.length - items.length + head.pdfs.length - pdfs.length };
}

const line = (x, max) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
const cents = (x, least) => (Number.isSafeInteger(x) && x >= least ? x : null);
const oneOf = (x, xs) => (xs.includes(x) ? x : "");
const rate = (x) => (/^\d{1,3}(\.\d{1,6})?$/.test(String(x === undefined || x === null ? "" : x)) ? String(x) : "");
const dayOf = (v) => (Number.isInteger(v) && v >= 1 && v <= 31 ? v : null);
const digits = (n) => String(n || "").replace(/\D/g, "");
/** One record as the vault keeps it, with `lacks`: what it must have and the pack does not say. Null where it is no record at all. */
export function tidy(x, today) {
  if (!x || !KINDS.includes(x.kind) || !x.data || typeof x.data !== "object") return null;
  const d = x.data, lacks = [], ask = [], name = line(d.name, 80), note = M.SECRET.test(d.note || "") ? "" : line(d.note, 2000);
  if (!name) return null;
  const pts = new Map();
  for (const p of Array.isArray(d.points) ? d.points : []) if (p && M.isDay(p.date) && p.date <= today && Number.isSafeInteger(p.cents)) pts.set(p.date, { date: p.date, cents: p.cents });
  const points = [...pts.values()].sort((a, b) => (a.date < b.date ? -1 : 1)); let data;
  if (x.kind === "account") {
    data = { name, bank: line(d.bank, 80), type: oneOf(d.type, M.TYPES), number: /^[\d -]*$/.test(d.number || "") ? line(d.number, 34) : "", currency: oneOf(d.currency || "MYR", M.CODES), note, points };
    if (!data.type) { lacks.push("its kind"); ask.push("type"); }
    if (!data.currency) return null;
    if (data.currency !== "MYR") { data.rate = rate(d.rate); if (!(Number(data.rate) > 0)) lacks.push("what one " + data.currency + " is in MYR"); }
  } else if (x.kind === "card") {
    const n = digits(d.number), e = /^(\d{2})\/(\d{2})$/.exec(d.expiry || "");
    data = { name, issuer: line(d.issuer, 80), kind: oneOf(d.kind, ["Credit", "Debit"]), network: oneOf(d.network, M.NETWORKS) || "Other", number: /^\d{12,19}$/.test(n) && M.luhn(n) ? n : "", expiry: e && +e[1] >= 1 && +e[1] <= 12 ? e[0] : "", note, points: d.kind === "Debit" ? [] : points };
    if (!data.kind) { lacks.push("whether it is credit or debit"); ask.push("kind"); }
    if (data.kind !== "Debit") { data.limit = cents(d.limit, 0); data.closeDay = dayOf(d.closeDay); data.dueDay = dayOf(d.dueDay); }
  } else if (d.method === "owed") {
    data = { name, lender: line(d.lender, 80), method: "owed", principal: cents(d.principal, 1), instalment: cents(d.instalment, 1), dueDay: dayOf(d.dueDay), security: line(d.security, 80), note, points };
  } else {
    data = { name, lender: line(d.lender, 80), method: oneOf(d.method, ["reducing", "flat"]), principal: cents(d.principal, 1), rate: rate(d.rate), months: Number.isInteger(d.months) && d.months >= 1 && d.months <= 600 ? d.months : null, first: M.isDay(d.first) ? d.first : "", security: line(d.security, 80), note, instalment: cents(d.instalment, 1) };
    for (const [k, says] of [["method", "how its interest is worked out"], ["principal", "what was borrowed"], ["rate", "its rate"], ["months", "how many instalments"], ["first", "its first instalment's day"]]) if (!data[k]) { lacks.push(says); if (k === "method") ask.push(k); }
    const o = d.owedOn;
    if (data.method !== "flat" && o && cents(o.cents, 0) !== null && M.isDay(o.date) && o.date <= today && (!data.first || o.date >= M.addMonths(data.first, -1))) data.owedOn = { cents: o.cents, date: o.date };
    if (!lacks.length) {
      data.instalment = data.instalment || M.instalmentOf(data);
      if (!M.schedule(data) || (data.method === "flat" && data.instalment * data.months < data.principal)) lacks.push("an instalment that pays it off");
    }
  }
  return { ref: line(x.ref, 80), kind: x.kind, data, why: line(x.why, 400), tail: digits(data.number) || digits(x.tail), out: x.out === true, lacks, ask };
}
/* a bank by the words of its name that tell it from another */
const COMMON = new Set(["bank", "berhad", "bhd", "sdn", "malaysia", "islamic", "digital", "the", "and", "of"]), says = (t) => String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !COMMON.has(w));
const bankOf = (d) => says(d.bank || d.issuer || d.lender), sameBank = (a, b) => !bankOf(a).length || !bankOf(b).length || bankOf(a).some((w) => bankOf(b).includes(w));
/** The record already kept that this one is about, or null: the one it was brought in as; one whose number ends as this one's does; or one of
 *  the same name with no other number. Never one in another currency, and never one of another bank on a name or a few last figures. */
export function matchOf(x, recs) {
  const k = x.tail, mine = recs.filter((r) => r.kind === x.kind && (x.kind !== "account" || (r.data.currency || "MYR") === x.data.currency));
  /* 1 the same number, 0 nothing to tell by, -1 another one */
  const number = (r) => { const n = digits(r.data.number), [a, b] = k.length < n.length ? [k, n] : [n, k]; return a.length < 4 ? 0 : !b.endsWith(a) ? -1 : a.length >= 8 || sameBank(r.data, x.data) ? 1 : -1; };
  return (x.id && recs.find((r) => r.id === x.id)) || mine.find((r) => number(r) === 1) || mine.find((r) => r.data.name.toLowerCase() === x.data.name.toLowerCase() && number(r) === 0 && sameBank(r.data, x.data)) || null;
}
/** What the pack would add to a record that stands: blanks filled and figures on days that have none. What he typed is never changed.
 *  `closed` holds the days its statements close on. {data, news} or null where it says nothing new. */
export function merge(rec, x, closed = new Set()) {
  const data = { ...rec.data }, news = [], WORD = { bank: "bank", issuer: "bank", lender: "lender", number: "number", expiry: "expiry", limit: "limit", closeDay: "closing day", dueDay: "due day", security: "what it is secured on", principal: "what was borrowed", instalment: "instalment", note: "note" };
  for (const [k, says] of Object.entries(WORD)) {
    const has = data[k], v = x.data[k], none = (y) => y === undefined || y === null || y === "";
    if (k in x.data && none(has) && !none(v) && !(rec.kind === "loan" && ["instalment", "dueDay"].includes(k) && rec.data.method !== "owed") && !(rec.data.kind === "Debit" && ["limit", "closeDay", "dueDay"].includes(k))) { data[k] = v; news.push(says); }
  }
  if ((rec.kind !== "loan" || rec.data.method === "owed") && rec.data.kind !== "Debit") {
    const had = new Set((rec.data.points || []).map((p) => p.date)), more = (x.data.points || []).filter((p) => !had.has(p.date) && !closed.has(p.date));
    if (more.length) { data.points = more.reduce((ps, p) => M.withPoint(ps, p.date, p.cents), rec.data.points || []); news.push(more.length === 1 ? "a figure" : more.length + " figures"); }
  }
  /* the lender's newest figure, where a loan's terms stand without one and still work out with it */
  const last = x.kind === "loan" && (x.data.owedOn || (x.data.points || []).slice(-1)[0]);
  if (last && rec.data.method === "reducing" && !rec.data.owedOn && last.cents >= 0 && last.date >= M.addMonths(rec.data.first, -1) && M.schedule({ ...data, owedOn: last })) { data.owedOn = { cents: last.cents, date: last.date }; news.push("what the lender says is owed"); }
  return news.length ? { data, news } : null;
}
/** What a form shows of it, for a record that must be finished by hand. */
export function valuesOf(x) {
  const d = x.data, c = (n) => M.money(n).replace("\u2212", "-"), out = {};
  for (const [k, v] of Object.entries({ ...d, limit: d.limit ? c(d.limit) : "", principal: d.principal ? c(d.principal) : "", instalment: d.instalment ? c(d.instalment) : "", owed: d.owedOn ? c(d.owedOn.cents) : "", owedDay: d.owedOn ? d.owedOn.date : "" })) if (v !== null && v !== undefined && v !== "" && typeof v !== "object") out[k] = String(v);
  return out;
}
