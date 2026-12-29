/* layout.js: what the words of a bank's PDF mean, by where they stand. It makes the same table a CSV gives (csv.js reads it on from
 * there), and what it cannot tell it says, never fills in: a year that is not in the file, a column with no name, an amount whose way
 * nothing proves. Pure: the words come in, nothing else is read. */
import { parseMoney, isDay, daysBetween, endOf } from "./model.js?v=be1ecb2d3b59";

const MON = { JAN: 1, FEB: 2, MAR: 3, MAC: 3, APR: 4, MAY: 5, MEI: 5, JUN: 6, JUL: 7, JULAI: 7, AUG: 8, OGO: 8, OGOS: 8, SEP: 9, SEPT: 9, OCT: 10, OKT: 10, NOV: 11, DEC: 12, DIS: 12,
  JANUARY: 1, JANUARI: 1, FEBRUARY: 2, FEBRUARI: 2, MARCH: 3, APRIL: 4, JUNE: 6, JULY: 7, AUGUST: 8, SEPTEMBER: 9, OCTOBER: 10, OKTOBER: 10, NOVEMBER: 11, DECEMBER: 12, DISEMBER: 12 };
const NAMES = Object.keys(MON).sort((a, b) => b.length - a.length).join("|"), p2 = (n) => String(n).padStart(2, "0");
const MONEY = /^\(?[+\-\u2212]?(?:RM|MYR|US\$|S\$|[$\u00a3\u20ac])?[+\-\u2212]?(?:\d{1,3}(?:,\d{3})+|\d+)?\.\d{2}\)?(?:CR|DR|[CD+\-\u2212])?$/i, MARK = /^(CR|DR|[+\-\u2212])$/i;
const HEAD = { balance: /\b(balance|baki)\b/i, out: /\b(debits?|withdrawals?|paid out|money out|payments?|keluar|pengeluaran|dr)\b/i, in: /\b(credits?|deposits?|paid in|money in|receipts?|masuk|kemasukan|cr)\b/i, amount: /\b(amount|jumlah|amaun|rm|myr)\b/i };
const OPENS = /\b(opening|beginning|previous|last statement) (statement )?balance|\bbalance (b\/?f|brought forward|from (last|previous) statement)|\b(b\/f|brought forward)\b|\bbaki (permulaan|awal|terdahulu|pembukaan|lepas|dibawa ke hadapan|b\/f)/i;
const SHUTS = /\b(closing|ending|new|current|outstanding|total outstanding) (statement )?balance|\bbalance (c\/?f|carried forward|due)|\b(c\/f|carried forward)\b|\bbaki (akhir|penutup|semasa|terkini|c\/f)/i;
const SUMS = /\b(sub ?-?total|total|jumlah|minimum|limit|page|muka surat|continued|bersambung|points?|mata ganjaran)\b/i;

/* ---- words to rows ---- */
/** The rows of a page from the top: each its words from the left, a word drawn in pieces made whole, one drawn twice (a printer's bold) taken once. */
export function rowsOf(words) {
  const rows = [];
  for (const w of words.slice().sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const r = rows.slice(-3).find((x) => Math.abs(x.y - w.y) <= Math.max(x.h, w.h) * 0.4);
    if (r) { r.words.push(w); r.h = Math.max(r.h, w.h); } else rows.push({ y: w.y, h: w.h, words: [w] });
  }
  for (const r of rows) {
    const out = [];
    for (const w of r.words.sort((a, b) => a.x0 - b.x0)) {
      const l = out[out.length - 1];
      if (l && l.t === w.t && Math.abs(l.x0 - w.x0) < w.h * 0.15) continue;
      if (l && !w.apart && w.x0 - l.x1 < w.h * 0.12) { l.t += w.t; l.x1 = w.x1; } else out.push({ ...w });
    }
    /* a mark or a currency that stands apart from its figure is the figure's */
    r.words = out.reduce((a, w) => { const l = a[a.length - 1]; if (l && MARK.test(w.t) && MONEY.test(l.t) && !/[a-z+\-\u2212]$/i.test(l.t) && w.x0 - l.x1 < w.h * 1.5) { l.t += w.t; l.end = l.x1; l.x1 = w.x1; } else a.push(w); return a; }, []);
    r.text = r.words.map((w) => w.t).join(" ");
  }
  return rows.sort((a, b) => a.y - b.y);
}
const isMoney = (w) => MONEY.test(w.t);
/** A figure as csv.js reads one: its sign before it, its CR or DR after it. */
const plain = (t) => { const s = t.replace(/\u2212/g, "-").replace(/US\$|S\$|[$\u00a3\u20ac]/g, ""), m = /^(.*\d)([+-])$/.exec(s); return m ? (m[2] === "-" ? "-" : "+") + m[1] : s; };
const cents = (t) => parseMoney(plain(t));
const signed = (t) => /^[+(-]|(CR|DR|[CD])$/i.test(plain(t));

/* ---- days ---- */
/** The day that starts at word i: {n: words used, d, m, y?, two?: the figures of a day and month whose order is not yet known}. */
function dayAt(ws, i, years) {
  const a = (ws[i] || { t: "" }).t.toUpperCase().replace(/^'/, "").replace(/,$/, ""), b = (ws[i + 1] || { t: "" }).t.toUpperCase().replace(/,$/, ""), c = (ws[i + 2] || { t: "" }).t, after = (ws[i + 3] || { t: "" }).t.toUpperCase();
  let m;
  const year = (y) => (y ? +(y.length === 2 ? "20" + y : y) : null), named = (n, d, mo, y) => (+d >= 1 && +d <= 31 ? { n, d: +d, m: MON[mo], y: year(y) } : null);
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(a))) return { n: 1, y: +m[1], m: +m[2], d: +m[3] };
  if ((m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(a))) return { n: 1, y: year(m[4]), two: [+m[1], +m[3]] };
  if ((m = /^(\d{1,2})[-/](\d{1,2})$/.exec(a))) return { n: 1, two: [+m[1], +m[2]] };
  if ((m = new RegExp("^(\\d{1,2})[-/. ]?(" + NAMES + ")(?:[-/. ]?(\\d{4}|\\d{2}))?$").exec(a))) return named(1, m[1], m[2], m[3]) && withYear(named(1, m[1], m[2], m[3]), b, c);
  if (/^\d{1,2}$/.test(a) && MON[b]) return withYear(named(2, a, b), c, after);
  if (MON[a] && /^\d{1,2}$/.test(b)) return withYear(named(2, b, a), c, after);
  return null;
  /* two figures after a day are its year only where the file names that year elsewhere: they may as well start the line's own text */
  function withYear(o, next, then) {
    if (!o || o.y) return o;
    if (/^20\d\d$/.test(next)) return { ...o, n: o.n + 1, y: +next };
    if (/^\d\d$/.test(next) && !MON[String(then).toUpperCase()] && years.has(2000 + +next)) return { ...o, n: o.n + 1, y: 2000 + +next };
    return o;
  }
}
const iso = (y, m, d) => { const s = y + "-" + p2(m) + "-" + p2(d); return isDay(s) ? s : null; };
/** Every whole day written in a text, with where it stands. */
function daysIn(text, monthFirst) {
  const out = [], re = new RegExp("(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})(?!\\d)|(\\d{1,2})(?:ST|ND|RD|TH)?[-/. ]?(" + NAMES + ")[-/., ]*(\\d{4}|\\d{2}(?!\\d))|(" + NAMES + ") (\\d{1,2}),? (\\d{4})", "gi");
  for (const m of text.matchAll(re)) {
    const y = (v) => (v.length === 2 ? "20" + v : v), s = m[1] ? iso(m[1], +m[2], +m[3]) : m[4] ? iso(y(m[6]), monthFirst ? +m[4] : +m[5], monthFirst ? +m[5] : +m[4]) : m[7] ? iso(y(m[9]), MON[m[8].toUpperCase()], +m[7]) : iso(m[12], MON[m[10].toUpperCase()], +m[11]);
    if (s) out.push({ day: s, at: m.index, end: m.index + m[0].length });
  }
  return out;
}
/* ---- what the file says of its own days ----
 * A day, a run of days or a month is the statement's own only where the words beside it say so: they lead back, with nothing else between,
 * to the word "statement" itself, or the whole row speaks of a balance and nothing else. Any other year in the file ("member since", a card's last
 * month, the rewards' "as at") is another matter's. It dates no line: he is asked. How many years the file names proves nothing either way. */
const set = (s) => new Set(s.split(" "));
const OWN = set("statement statements penyata"), MOVES = set("transaction transactions transaksi urusniaga");
const LEAD = set("e date dated day as at of for the this your is on and to from between month monthly period ended ending end issued account tarikh bagi bulan bulanan tempoh akaun dari daripada pada setakat sehingga hingga berakhir");
const KIND = set("savings saving simpanan current semasa consolidated bank card credit kad kredit deposit"), BALANCE = set("balance baki closing outstanding total ledger available jumlah akhir penutup terkini rm myr cr dr");
const POINTS = set("reward rewards point points loyalty miles ganjaran mata"), OTHER = new Set([...POINTS, ...set("previous last next prior past old terms conditions terma syarat since tax cukai")]);
const DAY = set("date dated tarikh as at on pada setakat sehingga hingga issued ended ending berakhir"), START = set("from period between tempoh dari daripada"), ENDS = set("ended ending berakhir"), AS_AT = set("as at setakat sehingga pada");
const THEN = /^[\s(]*(to|until|till|hingga|sehingga|[-\u2013\u2014~])[\s)]*$/i, tokens = (t) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** The boxes of a row: words with no wide gap between them, each with where it starts in the row's text. */
const boxesOf = (r) => { let at = 0; return r.words.reduce((a, w) => { const l = a[a.length - 1]; if (l && w.x0 - l.x1 < w.h * 1.2) { l.t += " " + w.t; l.x1 = w.x1; } else a.push({ t: w.t, x0: w.x0, x1: w.x1, at }); at += w.t.length + 1; return a; }, []); };
/** Every day, run of days and month the rows name: {from?, to, at, end, month?}. */
function namedIn(text, monthFirst) {
  const ds = daysIn(text, monthFirst), out = [], free = (x) => !out.some((o) => x.at < o.end && o.at < x.end);
  ds.forEach((a, i) => { const b = ds[i + 1], n = b ? daysBetween(a.day, b.day) : -1; if (b && n >= 0 && n <= 400 && THEN.test(text.slice(a.end, b.at))) out.push({ from: a.day, to: b.day, at: a.at, end: b.end }); });
  const short = new RegExp("(\\d{1,2}) ?(" + NAMES + ")[A-Z]* ?(?:TO|-|\\u2013|HINGGA) ?(\\d{1,2}) ?(" + NAMES + ")[A-Z]* ?(\\d{4})", "i").exec(text);
  if (short) { const y = +short[5], ma = MON[short[2].toUpperCase()], mb = MON[short[4].toUpperCase()], a = iso(ma > mb ? y - 1 : y, ma, +short[1]), b = iso(y, mb, +short[3]), x = { from: a, to: b, at: short.index, end: short.index + short[0].length }; if (a && b && free(x)) out.push(x); }
  for (const d of ds) if (free(d)) out.push({ to: d.day, at: d.at, end: d.end });
  let was = null;
  for (const m of text.matchAll(new RegExp("\\b(" + NAMES + ")[ ,'-]*(20\\d\\d)\\b", "gi"))) {
    const x = { to: endOf(m[2] + "-" + p2(MON[m[1].toUpperCase()])), at: m.index, end: m.index + m[0].length, month: true };
    if (was && was.to <= x.to && THEN.test(text.slice(was.end, x.at))) { was.to = x.to; was.end = x.end; } else if (free(x)) out.push(was = x);
  }
  return out.sort((a, b) => a.at - b.at);
}
/** Those, each with what its words say: `sure` where the statement itself is named, `fair` where a balance is, `asAt` where a day is called one. */
function runs(rows, monthFirst) {
  const boxes = rows.map(boxesOf), only = (ts, ...sets) => ts.every((t) => sets.some((s) => s.has(t))), some = (ts, s) => ts.some((t) => s.has(t));
  return rows.flatMap((r, i) => namedIn(r.text, monthFirst).map((x) => {
    const box = boxes[i].filter((b) => b.at <= x.at).pop(), inBox = tokens(r.text.slice(box.at, x.at));
    const at = boxes[i].flatMap((b, n) => (b.at < x.at ? tokens(r.text.slice(b.at, Math.min(b.at + b.t.length, x.at))).map((t) => [t, n]) : [])), before = at.map(([t]) => t);
    let k = before.length; while (k > 0 && LEAD.has(before[k - 1])) k--;
    let lead = before.slice(k), own = k > 0 && (OWN.has(before[k - 1]) || (x.from && MOVES.has(before[k - 1]))), row = r.text.slice(0, x.at) + " " + r.text.slice(x.end);
    if (own) {      /* what its own box says before it: "rewards statement", "previous statement date"; and "date of statement", the day's word first */
      for (let j = k - 2; j >= 0 && at[j][1] === at[k - 1][1] && !/\d/.test(before[j]); j--) { if (OTHER.has(before[j])) own = false; if (j >= k - 3 && /^(date|tarikh)$/.test(before[j])) lead = lead.concat("date"); }
    }
    else if (lead.length >= inBox.length) {
      /* nothing beside it but such words: the label may stand over it, in a box of its own */
      for (let j = i - 1; j >= 0 && j >= i - 2 && rows[j].page === r.page; j--) {
        const over = boxes[j].filter((b) => box.x1 > b.x0 - 10 && box.x0 < b.x0 + 120).sort((a, b) => Math.abs(a.x0 - box.x0) - Math.abs(b.x0 - box.x0))[0];
        if (!over) continue;
        const ts = tokens(over.t);
        if (some(ts, OWN) && only(ts, OWN, LEAD, KIND)) { own = true; lead = ts.concat(inBox); }
        else if (some(ts, BALANCE)) { row = rows[j].text; lead = ts.concat(inBox); }
        break;
      }
      const ts = tokens(row); if (!own && x.month && some(ts, OWN) && only(ts, OWN, LEAD, KIND)) own = true;      /* "January 2026 statement" */
    }
    /* a balance under a heading of points is the points' own */
    const day = some(lead, DAY) && (!some(lead, START) || some(lead, ENDS)), asAt = !x.from && !x.month && some(lead, AS_AT) && !rows.slice(Math.max(0, i - 3), i).some((o) => o.page === r.page && some(tokens(o.text), POINTS)), words = tokens(row).filter((t) => !/\d/.test(t));
    return { ...x, sure: !!own && !!(x.from || x.month || day), fair: asAt && some(words, set("balance baki")) && only(words, OWN, LEAD, KIND, BALANCE), asAt: !x.from && !x.month && some(lead, DAY) };
  }));
}

/* ---- the figures a statement gives by name ---- */
/* a figure on the label's own line, or under it in a box of labels with the figures below */
function labelled(rows, i, re) {
  const r = rows[i], m = re.exec(r.text);
  if (!m) return null;
  let n = 0, k = 0; for (; k < r.words.length && n + r.words[k].t.length <= m.index; k++) n += r.words[k].t.length + 1;
  const mine = r.words.slice(k), here = mine.filter(isMoney), last = Math.min(r.words.length - 1, k + m[0].split(" ").length - 1);
  if (here.length) { const next = r.words.slice(last + 1), own = next.findIndex(isMoney), other = next.findIndex((w) => /[a-z]{4}/i.test(w.t) && !isMoney(w)); return own >= 0 && (other < 0 || other > own) ? cents((other < 0 ? here[here.length - 1] : next[own]).t) : cents(here[here.length - 1].t); }
  const x0 = r.words[k].x0, x1 = r.words[last].x1;
  for (const u of rows.slice(i + 1, i + 4)) {
    if (u.page !== r.page || u.y - r.y > r.h * 5) break;
    const got = u.words.filter((w) => isMoney(w) && w.x1 > x0 - 8 && w.x0 < x1 + 8);
    if (got.length === 1) return u.words.some((w) => /[a-z]{3}/i.test(w.t) && !isMoney(w)) ? null : cents(got[0].t);
  }
  return null;
}

/* ---- the lines ---- */
const joins = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1;
/* the figures at the end of a row: what stands in its columns */
const tailOf = (r) => { let i = r.words.length; while (i > 0 && isMoney(r.words[i - 1])) i--; return i; };
function columnsOf(tx) {
  const cols = [];
  for (const { row, tail } of tx) for (const w of row.words.slice(tail)) {
    const span = { x0: w.x0, x1: w.end || w.x1, n: 1 }, hit = cols.filter((c) => joins(c, span));
    if (!hit.length) { cols.push(span); continue; }
    const c = hit[0]; for (const o of hit.slice(1)) { c.x0 = Math.min(c.x0, o.x0); c.x1 = Math.max(c.x1, o.x1); c.n += o.n; cols.splice(cols.indexOf(o), 1); }
    c.x0 = Math.min(c.x0, span.x0); c.x1 = Math.max(c.x1, span.x1); c.n++;
  }
  return cols.sort((a, b) => a.x0 - b.x0);
}
/* the head over the table names its columns: the nearest row above that names one, and the rows that touch it */
function nameColumns(cols, rows, first) {
  const f = rows[first]; let base = null;
  for (let i = first - 1; i >= 0 && rows[i].page === f.page && first - i <= 9; i--) {
    const r = rows[i];
    if (base && Math.abs(base.y - r.y) > r.h * 3) break;
    if (r.words.some(isMoney)) { if (base) break; continue; }
    const phrases = r.words.reduce((a, w) => { const l = a[a.length - 1]; if (l && w.x0 - l.x1 < w.h * 0.9) { l.t += " " + w.t; l.x1 = w.x1; } else a.push({ t: w.t, x0: w.x0, x1: w.x1 }); return a; }, []);
    for (const p of phrases) {
      const c = cols.filter((x) => p.x0 < x.x1 + 14 && p.x1 > x.x0 - 14).sort((a, b) => Math.min(b.x1, p.x1) - Math.max(b.x0, p.x0) - (Math.min(a.x1, p.x1) - Math.max(a.x0, p.x0)))[0];
      if (!c || c.is) continue;
      const both = HEAD.out.test(p.t) && HEAD.in.test(p.t), is = HEAD.balance.test(p.t) ? "balance" : both ? "amount" : ["out", "in", "amount"].find((k) => HEAD[k].test(p.t));
      if (is && !cols.some((x) => x.is === is)) { c.is = is; c.name = p.t; base = base || r; }
    }
  }
  return !!base;
}
const eachStep = (tx, a, bal, f) => { let n = 0; for (let i = 1; i < tx.length; i++) { const x = tx[i].cells[a], b = tx[i].cells[bal], was = tx[i - 1].cells[bal]; if (x === undefined || b === undefined || was === undefined) continue; if (!f(cents(x), cents(b) - cents(was))) return 0; n++; } return n; };
/* no head: a column is what its figures prove it to be, or nothing */
function proveColumns(cols, tx) {
  if (cols.some((c) => c.is)) return;
  if (cols.length === 1) { cols[0].is = "amount"; return; }
  const b = cols.length - 1;
  if (cols.length === 2 && eachStep(tx, 0, 1, (x, d) => Math.abs(x) === Math.abs(d)) >= 2) { cols[0].is = "amount"; cols[1].is = "balance"; }
  if (cols.length === 3) for (const [o, i] of [[0, 1], [1, 0]]) if (!cols.some((c) => c.is) && eachStep(tx, o, b, (x, d) => d === -Math.abs(x)) + eachStep(tx, i, b, (x, d) => d === Math.abs(x)) >= 2 && eachStep(tx, o, b, (x, d) => d === -Math.abs(x)) && eachStep(tx, i, b, (x, d) => d === Math.abs(x))) { cols[o].is = "out"; cols[i].is = "in"; cols[b].is = "balance"; }
}
/* amounts with no sign and no mark: the running balance says which way each went. Lines between two balances are told only where one
 * answer alone fits. What is left is not known, and is said to be. */
function wayByBalance(tx, a, b, open) {
  const unsure = []; let at = open, group = [];
  const settle = (to) => {
    const xs = group.map((i) => Math.abs(cents(tx[i].cells[a]))), fits = [];
    if (at !== null && to !== null && xs.length <= 12) for (let k = 0; k < 1 << xs.length && fits.length < 2; k++) if (xs.reduce((n, x, j) => n + (k >> j & 1 ? x : -x), 0) === to - at) fits.push(k);
    group.forEach((i, j) => { if (fits.length === 1) tx[i].cells[a] = (fits[0] >> j & 1 ? "+" : "-") + tx[i].cells[a]; else unsure.push(i); });
    group = []; at = to;
  };
  tx.forEach((t, i) => { if (t.cells[a] !== undefined) group.push(i); if (b >= 0 && t.cells[b] !== undefined) settle(cents(t.cells[b])); });
  if (group.length) settle(null);
  return unsure;
}

/** What a statement's PDF holds: {parts: [{table, shape, unsure, opens, closes, head}], from, to, needYear, bare, year, left, digits}. `parts` is one for
 *  each account or card in the file; `table` and `shape` are what csv.js's lines() takes. `bare`: some line has no year of its own; `year`, given back, is the
 *  newest line's. The `year` given is his, and stands over what the file says. */
export function layout(pages, year) {
  const rows = pages.flatMap((ws, page) => rowsOf(ws).map((r) => ({ ...r, page }))), all = rows.map((r) => r.text).join("\n");
  const years = new Set([...all.matchAll(/\b(20\d\d)\b/g)].map((m) => +m[1]));
  const starts = rows.map((r) => { const i = dayAt(r.words, 0, years) ? 0 : /^\d{1,4}\.?$/.test(r.words[0].t) && dayAt(r.words, 1, years) ? 1 : -1; if (i < 0) return null; const a = dayAt(r.words, i, years), b = dayAt(r.words, i + a.n, years); return { days: b ? [a, b] : [a], from: i + a.n + (b ? b.n : 0) }; });
  const pairs = starts.filter(Boolean).flatMap((s) => s.days).filter((d) => d.two).map((d) => d.two), monthFirst = pairs.some(([, b]) => b > 12) && !pairs.some(([a]) => a > 12);

  /* which rows are lines: a day, words, and a figure in the end columns; or the figure a row below its words; or, under a day, one more
   * line of the same day with no day of its own */
  const label = (r) => OPENS.test(r.text) || SHUTS.test(r.text), worded = (r, from, to) => r.words.slice(from, to).some((w) => /[a-z]{2}/i.test(w.t) && !isMoney(w));
  const dated = [], used = new Set();
  rows.forEach((r, i) => { const s = starts[i]; if (!s || label(r)) return; const tail = tailOf(r); if (tail < r.words.length && tail >= s.from && worded(r, s.from, tail)) dated.push({ i, row: r, tail, ...s }); });
  /* the days first: a figure is only a line's where most lines have theirs */
  const split = starts.map((s, i) => (s && !label(rows[i]) && tailOf(rows[i]) === rows[i].words.length && worded(rows[i], s.from, rows[i].words.length) ? i : -1)).filter((i) => i >= 0);
  if (split.length > dated.length) for (const i of split) {
    for (let k = i + 1; k < rows.length && k <= i + 3 && !starts[k] && !label(rows[k]) && rows[k].page === rows[i].page; k++) { const tail = tailOf(rows[k]); if (tail < rows[k].words.length) { dated.push({ i, row: rows[k], tail, ...starts[i], lead: rows[i], by: k }); used.add(k); break; } }
  }
  dated.sort((a, b) => a.i - b.i);
  const cols = columnsOf(dated), textAt = dated.length ? Math.min(...dated.map((t) => (t.lead || t.row).words[t.from].x0)) : 0, moneyAt = cols.length ? cols[0].x0 : 0;
  if (dated.length) nameColumns(cols, rows, dated[0].i);
  const named = cols.some((c) => c.is), live = named ? cols.filter((c) => c.is) : cols, colOf = (w) => live.findIndex((c) => joins(c, { x0: w.x0, x1: w.end || w.x1 }));
  const byRow = new Map(dated.map((t) => [t.i, t])), events = [], left = [], pitch = Math.max(10, ...rows.slice(0, 200).map((r) => r.h)) * 2.6;
  const balAt = live.findIndex((c) => c.is === "balance"), everyBal = balAt >= 0 && dated.length > 1 && dated.every((t) => t.row.words.slice(t.tail).some((w) => colOf(w) === balAt));
  let last = null, tailRow = null, more = 0;
  const cut = (r, from, tail) => { const cells = []; let end = tail; while (end < r.words.length && colOf(r.words[end]) < 0) end++; for (const w of r.words.slice(end)) { const c = colOf(w); if (c >= 0) cells[c] = plain(w.t); } return { cells, text: r.words.slice(from, end).filter((w, k, a) => !(k === a.length - 1 && /^(RM|MYR)$/i.test(w.t))).map((w) => w.t).join(" ") }; };
  rows.forEach((r, i) => {
    const t = byRow.get(i);
    if (t) {
      const got = cut(t.row, t.lead ? 0 : t.from, t.tail), text = t.lead ? t.lead.words.slice(t.from).map((w) => w.t).join(" ") + " " + got.text : got.text;
      if (got.cells.some((c) => c !== undefined)) { last = { days: t.days, text: text.trim(), cells: got.cells, i }; events.push({ tx: last }); tailRow = t.lead ? rows[t.by] : r; more = 0; return; }
    }
    if (used.has(i)) return;
    const o = labelled(rows, i, OPENS), c = labelled(rows, i, SHUTS);
    if (o !== null) events.push({ open: o, i }); if (c !== null) events.push({ shut: c, i });
    if (o !== null || c !== null) { last = null; return; }
    const tail = tailOf(r), near = last && tailRow && r.page === tailRow.page && r.y - tailRow.y <= pitch, holds = r.words.slice(tail).some((w) => colOf(w) >= 0);
    /* where every line with a day has its balance beside it, a row under one with a figure and no balance is no line of its own: it is
       what the line above was in another money, or a fee already in it, and it stays in that line's words */
    if (near && !starts[i] && holds && everyBal && last.cells[balAt] !== undefined && !r.words.slice(tail).some((w) => colOf(w) === balAt) && !SUMS.test(r.text) && r.words[0].x0 >= textAt - 4) { last.text += " " + r.text; tailRow = r; return; }
    if (near && !starts[i] && holds && !SUMS.test(r.text) && worded(r, 0, tail) && r.words[0].x0 >= textAt - 4) {
      const got = cut(r, 0, tail); last = { days: last.days, text: got.text, cells: got.cells, i }; events.push({ tx: last }); tailRow = r; more = 0; return;
    }
    if (near && !starts[i] && !holds && more < 4 && !label(r) && !SUMS.test(r.text) && r.words[0].x0 >= textAt - 4 && r.words[0].x0 < moneyAt) { last.text += " " + r.text; tailRow = r; more++; return; }
    if (tail < r.words.length) { left.push(r.text.slice(0, 160)); last = null; }
  });

  /* one part for each opening balance that is not only the last page's figure carried over */
  const mine = new Set(events.filter((e) => e.tx).map((e) => e.tx.i)), says = runs(rows.filter((_, i) => !mine.has(i)), monthFirst), parts = [], bal = live.findIndex((c) => c.is === "balance");
  let now = { opens: [], closes: [], tx: [], at: 0 }, seen = 0;
  for (const e of events) {
    const here = e.tx ? e.tx.i : e.i;
    if (e.tx) { now.tx.push(e.tx); seen = here; continue; }
    if (e.shut !== undefined) { now.closes.push(e.shut); now.last = e.shut; seen = here; continue; }
    const run = now.tx.length && bal >= 0 ? cents((now.tx[now.tx.length - 1].cells[bal]) || "") : null;
    if (now.tx.length && e.open !== run && e.open !== now.last && !now.opens.includes(e.open)) { parts.push(now); now = { opens: [], closes: [], tx: [], at: seen + 1 }; }
    if (!now.tx.length) now.opens.push(e.open);
  }
  parts.push(now);
  /* his year is the one the newest line is in; one that then falls after it is of the year before */
  const told = () => { const ds = parts.flatMap((p) => p.tx).map((t) => t.days[t.days.length - 1]).map((d) => { const [m, k] = d.two ? (monthFirst ? d.two : [d.two[1], d.two[0]]) : [d.m, d.d]; return m * 100 + k; });
    let up = 0; for (let i = 1; i < ds.length; i++) up += Math.sign(ds[i] - ds[i - 1]); const n = up < 0 ? ds[0] : ds[ds.length - 1]; return n ? year + "-" + p2(Math.floor(n / 100)) + "-" + p2(n % 100) : null; };
  const dayOn = (d, anchor) => {
    const [m, k] = d.two ? (monthFirst ? d.two : [d.two[1], d.two[0]]) : [d.m, d.d];
    if (d.y) return iso(d.y, m, k);
    if (!anchor) return null;
    const y = +anchor.slice(0, 4), s = iso(y, m, k);
    return s && s <= anchor ? s : iso(y - 1, m, k) || s;
  };
  /* what the file says of itself is taken only where all of it dates the lines alike. A balance's day is the end of the lines only where it
   * stands near the newest of them: a hundred days off, it is as well the day they opened */
  const undated = parts.flatMap((p) => p.tx).flatMap((t) => t.days).filter((d) => !d.y), bare = undated.length > 0, on = (to) => undated.map((d) => dayOn(d, to) || "");
  const agreed = (xs) => (xs.length && new Set(xs.map((x) => on(x.to).join())).size === 1 ? xs.reduce((a, x) => (x.to > a ? x.to : a), "") : null);
  const sure = says.filter((x) => x.sure), fair = says.filter((x) => x.fair && daysBetween(on(x.to).sort().pop() || x.to, x.to) <= 100);
  const said = bare ? agreed(sure.length ? sure : fair) : null, anchor = year ? told() : said, needYear = bare && !said, dayOf = (d) => dayOn(d, anchor);
  const kept = parts.filter((p) => p.tx.length).map((p) => {
    const top = p.tx[0].i, first = dayOf(p.tx[0].days[0]), end = dayOf(p.tx[p.tx.length - 1].days[0]);
    if (first && end && first > end) p.tx.reverse();      /* newest first is turned round, so a running balance runs the right way */
    if (!named) { proveColumns(live, p.tx); }
    const at = (is) => live.findIndex((c) => c.is === is), a = at("amount"), b = at("balance");
    const bareAmounts = a >= 0 && !p.tx.some((t) => t.cells[a] !== undefined && signed(t.cells[a]));
    let unsure = bareAmounts ? wayByBalance(p.tx, a, b, p.opens.length ? p.opens[p.opens.length - 1] : null) : [];
    /* two days on a line are the day it was made and the day it was entered: the later is the statement's */
    const table = [["Day", "Line", ...live.map((c, k) => c.name || "Figures " + (k + 1))]];
    unsure = new Set(unsure); const loose = new Set();
    p.tx.forEach((t, k) => { const ds = t.days.map(dayOf).filter(Boolean).sort(); if (unsure.has(k)) loose.add(table.length); table.push([ds[ds.length - 1] || "", t.text.replace(/\s+/g, " ").trim(), ...live.map((_, c) => t.cells[c] || "")]); });
    const col = (is) => { const c = at(is); return c < 0 ? -1 : c + 2; };
    return { table, shape: { head: 1, date: 0, text: 1, amount: col("amount"), out: col("out"), in: col("in"), balance: col("balance"), mark: -1, monthFirst: false }, unsure: loose, opens: p.opens, closes: p.closes, head: rows.slice(p.at, top).map((r) => r.text).join(" ") };
  });
  /* the days it runs: the statement's own; or, where no words say whose they are, a run that holds every line, or a day soon after the last */
  const ds = kept.flatMap((p) => p.table.slice(1).map((r) => r[0])).filter(Boolean).sort(), first = ds[0], end = ds[ds.length - 1], trust = year && bare ? [] : sure, held = says.filter((x) => end && (x.from ? x.from <= first && x.to >= end : x.asAt && x.to >= end && daysBetween(end, x.to) <= 31));
  const span = trust.find((x) => x.from) || held.find((x) => x.from), upTo = span || trust.find((x) => !x.month) || held[0], known = !bare || !!anchor;
  return { parts: kept, from: known && span ? span.from : null, to: known && upTo ? upTo.to : null, needYear, bare, year: end ? +end.slice(0, 4) : null, left: left.slice(0, 40), digits: all.replace(/[^0-9]+/g, " ") };
}
/** The opening and closing the file names that its own lines agree with; where none agree, the nearest it names, and `proved` is false. */
export function settle(part, lines, isCard) {
  const sum = lines.reduce((n, l) => n + l.amount, 0) * (isCard ? -1 : 1);
  for (const o of part.opens.slice().reverse()) for (const c of part.closes) if (o + sum === c) return { opening: o, closing: c, proved: true };
  return { opening: part.opens.length ? part.opens[part.opens.length - 1] : null, closing: part.closes.length ? part.closes[part.closes.length - 1] : null, proved: false };
}
