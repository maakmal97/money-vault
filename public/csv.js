/* csv.js: a bank's own CSV read on the device. It guesses which column is which and says so; the page shows the guess beside the
 * first lines, and he changes what is wrong before anything is kept. Reads nothing but the text it is given. */
import { parseMoney, isDay } from "./model.js?v=be1ecb2d3b59";

/** Rows of cells. Quotes, doubled quotes, line breaks inside quotes; the comma, semicolon or tab that the first lines use most. */
export function rows(text) {
  const s = String(text).replace(/^\uFEFF/, ""), head = s.slice(0, 4000);
  const sep = [",", ";", "\t"].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const out = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; continue; }
    if (c === '"' && !cell.trim()) { quoted = true; cell = ""; } else if (c === sep) { row.push(cell.trim()); cell = ""; } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) out.push(row);
  return out;
}

const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, MEI: 5, JUN: 6, JUL: 7, AUG: 8, OGO: 8, SEP: 9, OCT: 10, OKT: 10, NOV: 11, DEC: 12, DIS: 12, MAC: 3 };
const p2 = (n) => String(n).padStart(2, "0");
/** A day as a bank writes it, to "YYYY-MM-DD", or null. `monthFirst` reads 03/04 as 4 March. */
export function parseDay(text, monthFirst) {
  const s = String(text || "").trim().replace(/^'/, "").toUpperCase();
  let m, y, mo, d;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s))) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?:[T ,].*)?$/.exec(s))) { y = m[3]; [d, mo] = monthFirst ? [m[2], m[1]] : [m[1], m[2]]; }
  else if ((m = /^(\d{1,2})[-/. ]?([A-Z]{3})[A-Z]*[-/., ]*(\d{4}|\d{2})(?:[T ,].*)?$/.exec(s))) { d = m[1]; mo = MON[m[2]]; y = m[3]; }
  else return null;
  if (!mo) return null;
  if (String(y).length === 2) y = "20" + y;
  const day = y + "-" + p2(+mo) + "-" + p2(+d);
  return isDay(day) ? day : null;
}

const NAMES = {
  date: /\b(date|tarikh)\b/i, text: /(description|details|particular|narrative|merchant|payee|transaction(?! date| amount| type)|keterangan|butiran|reference)/i,
  out: /\b(debit|withdrawals?|money out|paid out|keluar)\b/i, in: /\b(credit(?! card)|deposits?|money in|paid in|masuk)\b/i,
  amount: /\b(amount|jumlah|amaun)\b/i, balance: /\b(balance|baki)\b/i,
};
const MARK = /^(CR|DR|C|D|CREDIT|DEBIT)\.?$/i, isIn = (s) => /^C/i.test(s);
/** A guess at the shape: {head: how many rows stand above the lines, date, text, amount, out, in, balance, mark: column numbers or -1, monthFirst}. */
export function guess(table) {
  const g = { head: 0, date: -1, text: -1, amount: -1, out: -1, in: -1, balance: -1, mark: -1, monthFirst: false };
  const h = table.slice(0, 40).findIndex((r) => r.some((c) => NAMES.date.test(c)) && r.some((c) => NAMES.amount.test(c) || NAMES.out.test(c) || NAMES.in.test(c)));
  if (h >= 0) {
    g.head = h + 1;
    /* a column of CR and DR is known by its cells: its head may say Debit/Credit, which is no column of money */
    g.mark = table[h].findIndex((_, i) => { const cells = table.slice(g.head).map((r) => r[i]).filter(Boolean); return cells.length > 0 && cells.filter((c) => MARK.test(c)).length > cells.length * 0.6; });
    table[h].forEach((c, i) => {
      if (i === g.mark) return;
      for (const k of ["date", "balance", "out", "in", "amount", "text"]) {
        if (!NAMES[k].test(c)) continue;
        if (g[k] < 0) g[k] = i;
        break;
      }
    });
    if (g.out >= 0 && g.in < 0 && g.amount < 0) { g.amount = g.out; g.out = -1; }
    if (g.out >= 0 && g.in >= 0) g.amount = -1; else { g.out = -1; if (g.amount < 0) { g.amount = g.in; } g.in = -1; }
  } else {
    /* no heads: by what most of the cells in each column are */
    const wide = Math.max(0, ...table.map((r) => r.length)), share = (i, f) => table.filter((r) => r[i] && f(r[i])).length / Math.max(1, table.length);
    for (let i = 0; i < wide; i++) {
      if (share(i, (c) => MARK.test(c)) > 0.6) g.mark = i;
      else if (g.date < 0 && share(i, (c) => parseDay(c) || parseDay(c, true)) > 0.6) g.date = i;
      else if (share(i, (c) => parseMoney(c) !== null) > 0.6) { if (g.amount < 0) g.amount = i; else if (g.balance < 0) g.balance = i; } else if (g.text < 0 && share(i, (c) => /[a-z]{3}/i.test(c)) > 0.6) g.text = i;
    }
  }
  if (g.text < 0) {
    const body = table.slice(g.head), used = [g.date, g.amount, g.out, g.in, g.balance, g.mark];
    const len = (body[0] || []).map((_, i) => (used.includes(i) ? -1 : body.reduce((n, r) => n + String(r[i] || "").replace(/[^a-z]/gi, "").length, 0)));
    g.text = len.length ? len.indexOf(Math.max(...len)) : -1;
  }
  if (g.date >= 0) {
    const days = table.slice(g.head).map((r) => r[g.date]).filter(Boolean);
    g.monthFirst = days.filter((d) => parseDay(d)).length < days.filter((d) => parseDay(d, true)).length;
  }
  return g;
}
/** The lines under a shape: {lines, from: the row each came from, skipped, opening, closing, marked, breaks: the
 *  first line the file's own running balance disagrees with, or -1}. `flip` is for a card's file, where a purchase is written as a plus.
 *  A CR or a DR, in a column or after the amount, says which way a line went whatever else does; in a file that marks only its credits,
 *  a line with no mark is money out. `card` says what the running balance is: what is owed, which a purchase raises. */
export function lines(table, g, flip, card = flip) {
  const out = [], skipped = [], bal = [], from = [], tail = (r) => (/\d\s*(CR|DR|C|D)\.?$/i.exec(String(r[g.amount] || "").trim()) || [])[1];
  const said = (r) => (g.mark >= 0 && MARK.test(r[g.mark] || "") ? r[g.mark] : g.amount >= 0 ? tail(r) : null), marks = table.slice(g.head).map(said).filter(Boolean);
  const onlyIn = marks.length > 0 && marks.every(isIn);
  for (let i = g.head; i < table.length; i++) {
    const r = table[i], date = g.date >= 0 ? parseDay(r[g.date], g.monthFirst) : null;
    let cents = null;
    if (g.amount >= 0) {
      cents = parseMoney(r[g.amount]);
      const m = said(r);
      if (cents !== null) cents = m ? (isIn(m) ? 1 : -1) * Math.abs(cents) : marks.length ? (onlyIn !== !!flip ? -1 : 1) * Math.abs(cents) : flip ? -cents : cents;
    } else {
      const o = g.out >= 0 ? parseMoney(r[g.out]) : null, n = g.in >= 0 ? parseMoney(r[g.in]) : null;
      if (o !== null || n !== null) cents = (Math.abs(n || 0) - Math.abs(o || 0)) * (flip ? -1 : 1);
    }
    if (!date || cents === null) { skipped.push(r); continue; }
    if (!cents) continue;
    out.push({ date, text: (g.text >= 0 && r[g.text] ? r[g.text] : "No description").replace(/\s+/g, " ").slice(0, 200), amount: cents }); from.push(i);
    bal.push(g.balance >= 0 ? parseMoney(r[g.balance]) : null);
  }
  /* newest first is turned round, so the running balance runs the right way */
  if (out.length > 1 && out[0].date > out[out.length - 1].date) { out.reverse(); bal.reverse(); from.reverse(); }
  const res = { lines: out, from, skipped, opening: null, closing: null, breaks: -1, marked: marks.length > 0 };
  /* one line alone proves nothing: its own amount would be what its balance is checked by */
  if (out.length > 1 && bal.every((b) => b !== null)) {
    const way = card ? -1 : 1, first = bal[0] - way * out[0].amount;
    /* only where the bank's running balance agrees with its own lines all the way down */
    let at = first; res.breaks = out.findIndex((l, i) => (at += way * l.amount) !== bal[i]);
    if (res.breaks < 0) { res.opening = first; res.closing = bal[bal.length - 1]; }
  }
  return res;
}
