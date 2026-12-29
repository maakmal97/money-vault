/* model.js: what the figures mean. Pure sums over plain records: no page, no store, no clock of its own (every date is passed in),
 * so the suite runs these very lines. Money is whole cents throughout; a day is "YYYY-MM-DD" and a month "YYYY-MM". */

/* ---- money and days ---- */

/** "1,234.50" to 123450, or null. A minus, a true minus, brackets or a DR after it make it less than nothing. */
export function parseMoney(text) {
  let s = String(text == null ? "" : text).trim().replace(/\s+/g, "").replace(/\u2212/g, "-").toUpperCase(), sign = 1;
  if (/^\(.+\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  s = s.replace(/^(MYR|RM)/, "");
  if (/(DR|D)$/.test(s)) { sign = -1; s = s.replace(/(DR|D)$/, ""); } else s = s.replace(/(CR|C)$/, "");
  if (/^[+-]/.test(s)) { if (s[0] === "-") sign = -sign; s = s.slice(1); } else if (/[+-]$/.test(s)) { if (s.endsWith("-")) sign = -sign; s = s.slice(0, -1); }
  s = s.replace(/^(MYR|RM)/, "");
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(s) && !/^\.\d{1,2}$/.test(s)) return null;
  const [whole, part = ""] = s.replace(/,/g, "").split(".");
  const cents = Number(whole || 0) * 100 + Number((part + "00").slice(0, 2));
  return Number.isSafeInteger(cents) ? (cents ? sign * cents : 0) : null;
}
/** 123450 to "1,234.50"; less than nothing takes the true minus. */
export function money(cents) {
  const n = Math.abs(Math.round(cents)), s = String(Math.floor(n / 100)).replace(/\B(?=(\d{3})+$)/g, ",") + "." + String(n % 100).padStart(2, "0");
  return (cents < 0 && n ? "\u2212" : "") + s;
}
export const amount = (cents, code) => (cents < 0 ? "\u2212" : "") + (code || "MYR") + " " + money(Math.abs(cents));

const pad = (n) => String(n).padStart(2, "0");
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function isDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  return !!m && +m[1] >= 1950 && +m[1] <= 2199 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= daysIn(+m[1], +m[2]);
}
export const dayOf = (date) => date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
export const showDay = (s) => (isDay(s) ? s.slice(8) + " " + MONTHS[+s.slice(5, 7) - 1] + " " + s.slice(0, 4) : "");
export const showMonth = (m) => MONTHS[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
export const shortMonth = (m) => MONTHS[+m.slice(5, 7) - 1];
/** The same day n months on, held to the month's end; `day` is the day first meant, so 31 Jan goes to 28 Feb and on to 31 Mar. */
export function addMonths(s, n, day) {
  const at = +s.slice(0, 4) * 12 + (+s.slice(5, 7) - 1) + n, y = Math.floor(at / 12), m = (at % 12) + 1;
  return y + "-" + pad(m) + "-" + pad(Math.min(day || +s.slice(8), daysIn(y, m)));
}
export const monthOf = (s) => s.slice(0, 7);
export const nextMonth = (m, n = 1) => addMonths(m + "-01", n).slice(0, 7);
export const endOf = (m) => m + "-" + pad(daysIn(+m.slice(0, 4), +m.slice(5, 7)));
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
/** The next day of the month that is `day`, today included. */
export function nextDay(day, today) {
  const here = addMonths(today.slice(0, 8) + "01", 0, day);
  return here >= today ? here : addMonths(today.slice(0, 8) + "01", 1, day);
}

/* ---- what an account holds and a card owes ---- */

/** Every known figure of an account or a card, oldest first: the ones typed and the closing of each statement. On one day a typed one stands. */
export function points(rec, statements) {
  const by = new Map();
  for (const s of statements) if (s.data.owner === rec.id) by.set(s.data.to, { date: s.data.to, cents: s.data.closing, from: "statement" });
  for (const p of rec.data.points || []) by.set(p.date, { ...p, from: "typed" });
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
export function figureAt(pts, day) {
  let got = null;
  for (const p of pts) if (p.date <= day) got = p;
  return got;
}
export const latest = (rec, statements) => points(rec, statements).pop() || null;
/** The typed figures with one more; the same day's is replaced. */
export function withPoint(pts, date, cents) {
  return (pts || []).filter((p) => p.date !== date).concat({ date, cents }).sort((a, b) => (a.date < b.date ? -1 : 1));
}
export const toMYR = (cents, data) => (!data.currency || data.currency === "MYR" ? cents : Math.round(cents * Number(data.rate || 0)));

/** A debit card owes nothing: it spends what its account holds. */
export const owing = (c) => c.data.kind !== "Debit";
export const TYPES = ["Current", "Savings", "Fixed deposit", "Investment", "E-wallet", "Cash"], NETWORKS = ["Visa", "Mastercard", "MyDebit", "American Express", "UnionPay", "JCB", "Other"];
export const CODES = ["MYR", "USD", "SGD", "GBP", "EUR", "AUD", "JPY", "CNY", "HKD", "IDR", "THB", "SAR"];
/** The check figure every card number carries: a slip of one digit, or two changed about, fails it. */
export function luhn(n) { let s = 0; [...n].reverse().forEach((c, i) => { let x = +c; if (i % 2) { x *= 2; if (x > 9) x -= 9; } s += x; }); return s % 10 === 0; }
/** Words that may hold a card's CVV or PIN, which no note here may. */
export const SECRET = /\b(cvv|cvc|pin)\b/i;
/** Days until a card runs out, from "08/29": it holds to the end of that month. Null where no expiry is kept. */
export const runsOut = (expiry, today) => (/^\d\d\/\d\d$/.test(expiry || "") ? daysBetween(today, endOf("20" + expiry.slice(3) + "-" + expiry.slice(0, 2))) : null);
/** The network a card number belongs to by its first figures, or null. */
export const networkOf = (n) => { const s = String(n || "").replace(/\D/g, ""); return /^4/.test(s) ? "Visa" : /^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(s) ? "Mastercard" : /^3[47]/.test(s) ? "American Express" : /^62/.test(s) ? "UnionPay" : /^35(2[89]|[3-8])/.test(s) ? "JCB" : null; };
export function cardNow(rec, statements, today) {
  const at = latest(rec, statements), owed = at ? at.cents : null, limit = rec.data.limit || null;
  return { owed, at: at && at.date, used: owed !== null && limit ? Math.max(0, owed) / limit : null, left: owed !== null && limit ? limit - owed : null,
    due: rec.data.dueDay ? nextDay(rec.data.dueDay, today) : null, closes: rec.data.closeDay ? nextDay(rec.data.closeDay, today) : null };
}

/* ---- loans ---- */

/** The instalment that clears a loan in its months, to the cent above. */
export function instalmentOf({ principal, rate, months, method }) {
  const r = Number(rate) / 100;
  if (method === "flat") return Math.ceil((principal + principal * r * months / 12) / months - 1e-6);
  if (!r) return Math.ceil(principal / months);
  const m = r / 12;
  return Math.ceil(principal * m / (1 - Math.pow(1 + m, -months)) - 1e-6);
}
/** Every instalment: {k, date, interest, principal, left}. Reducing: interest on what is owed that month. Flat: the whole interest is set on
 *  the first day and spread by the rule of 78, as hire purchase does. Null where the instalment would never clear it. */
export function schedule(loan) {
  const { principal, months, instalment, first, method } = loan, r = Number(loan.rate) / 100, rows = [], day = +first.slice(8);
  if (method === "flat") {
    const interest = Math.max(0, instalment * months - principal), all = months * (months + 1);
    let had = 0, left = principal;
    for (let k = 1; k <= months; k++) {
      const upto = k === months ? interest : Math.round(interest * k * (2 * months - k + 1) / all), i = upto - had, p = k === months ? left : instalment - i;
      had = upto; left -= p;
      rows.push({ k, date: addMonths(first, k - 1, day), interest: i, principal: p, left });
    }
    return rows;
  }
  let left = principal, k = 0, from = 0;
  const known = loan.owedOn && isDay(loan.owedOn.date) ? loan.owedOn : null;
  while (left > 0) {
    k++;
    const date = addMonths(first, k - 1, day);
    /* the lender's own figure, where he has given one, stands from its day on */
    if (known && !from && date > known.date) { left = known.cents; from = k; if (left <= 0) break; }
    const i = Math.round(left * r / 12);
    if (instalment <= i || k > 1200) return null;
    /* the last agreed month takes the few cents that rounding has left, and no more than those */
    const last = left + i <= instalment || (k === months && left + i - instalment <= Math.max(100, months * 2)), p = last ? left : instalment - i;
    left -= p;
    rows.push({ k, date, interest: i, principal: p, left });
  }
  return rows;
}
/** A loan kept by what is owed alone, its terms not known: its figures are typed on their days, as a card's are. */
export const byFigure = (l) => l.data.method === "owed";
/** Where a loan stands on a day, taking it that each instalment due by then was paid. One kept by its figures stands at the newest: `owed` is
 *  null where it has none. */
export function loanNow(loan, today) {
  if (loan.method === "owed") {
    const p = figureAt(loan.points || [], today), owed = p ? p.cents : null, each = owed > 0 && loan.instalment && loan.dueDay ? Math.min(owed, loan.instalment) : 0;
    return { rows: [], paid: 0, count: 0, owed, at: p && p.date, left: 0, interestLeft: 0, interestPaid: 0, next: each ? { date: nextDay(loan.dueDay, today), interest: 0, principal: each } : null, ends: null, instalmentsLeft: each };
  }
  const rows = schedule(loan);
  if (!rows) return null;
  const paid = rows.filter((x) => x.date <= today), rest = rows.filter((x) => x.date > today), sum = (a) => a.reduce((n, x) => n + x.interest, 0);
  const known = loan.method !== "flat" && loan.owedOn && loan.owedOn.date <= today ? loan.owedOn : null;
  let owed = paid.length ? paid[paid.length - 1].left : loan.principal;
  if (known && !paid.some((x) => x.date > known.date)) owed = known.cents;
  return { rows, paid: paid.length, count: rows.length, owed, left: rest.length, interestLeft: sum(rest), interestPaid: sum(paid),
    next: rest[0] || null, ends: rows.length ? rows[rows.length - 1].date : null, instalmentsLeft: rest.reduce((n, x) => n + x.interest + x.principal, 0) };
}
export function yearly(rows) {
  const by = new Map();
  for (const x of rows) {
    const y = x.date.slice(0, 4), o = by.get(y) || { year: y, paid: 0, interest: 0, principal: 0, left: 0 };
    o.paid += x.interest + x.principal; o.interest += x.interest; o.principal += x.principal; o.left = x.left;
    by.set(y, o);
  }
  return [...by.values()];
}
/** What an extra sum each month from now would do to a reducing loan: months saved and interest saved. */
export function extra(loan, today, more) {
  const now = loanNow(loan, today);
  if (!now || loan.method !== "reducing" || !now.next || more <= 0) return null;
  const r = Number(loan.rate) / 1200;
  let left = now.owed, n = 0, interest = 0;
  while (left > 0) { const i = Math.round(left * r); interest += i; left = left + i - (loan.instalment + more); n++; }
  return { months: now.left - n, interest: now.interestLeft - interest };
}
/* a past day before a loan had begun owed nothing on it; as of now it is owed, however far off its first instalment */
const loanOwedAt = (loan, day, today) => {
  if (day < today && day < addMonths(loan.first, -1)) return 0;
  const now = loanNow(loan, day);
  return now ? now.owed : loan.principal;
};

/* ---- statements ---- */

export const CATEGORIES = ["Income", "Home", "Bills", "Food", "Transport", "Shopping", "Health", "Family", "Travel", "Fees and interest", "Other", "Transfer"];
export const NONE = "Not sorted";
/** A line's text with what changes from month to month taken out: figures, references, dates. */
export function merchant(text) {
  const s = String(text || "").toUpperCase().replace(/[^A-Z0-9&'. ]+/g, " ").split(/\s+/)
    .filter((w) => w && !/\d/.test(w) && !/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/.test(w)).join(" ").trim();
  return s || String(text || "").toUpperCase().trim();
}
/** What a line was for: his own word for it, else the first rule its text meets, else a payment to a card, else nothing. */
export function categoryOf(line, rules, isCard) {
  if (line.cat) return line.cat;
  const t = " " + merchant(line.text) + " ";
  for (const r of rules || []) if (t.includes(" " + r.has + " ")) return r.cat;
  if (isCard && line.amount > 0 && /\b(PAYMENT|PYMT|BAYARAN|THANK YOU)\b/.test(t)) return "Transfer";
  return NONE;
}
/** Does it add up? For an account the opening and every line make the closing; for a card, what is owed falls by what comes in. */
export function check(s, isCard) {
  const sum = s.lines.reduce((n, l) => n + l.amount, 0), want = isCard ? s.opening - sum : s.opening + sum;
  return { sum, want, off: s.closing - want, inn: s.lines.reduce((n, l) => n + Math.max(0, l.amount), 0), out: s.lines.reduce((n, l) => n - Math.min(0, l.amount), 0) };
}
/** Another statement of the same account over some of the same days, which would count its lines twice. */
export const overlap = (s, id, statements) => statements.find((x) => x.id !== id && x.data.owner === s.owner && x.data.from <= s.to && s.from <= x.data.to) || null;
/** The statement before this one, where this does not open at what that one closed at: one between them may be missing. */
export function broken(s, id, statements) {
  const was = statements.filter((x) => x.id !== id && x.data.owner === s.owner && x.data.to < s.from).sort((a, b) => (a.data.to < b.data.to ? 1 : -1))[0];
  return was && was.data.closing !== s.opening ? was : null;
}
/** Every line whose words or amount hold what he typed, newest first. */
export function find(statements, text) {
  const words = String(text).toUpperCase().trim().split(/\s+/).filter(Boolean), out = [];
  if (!words.length || words.join("").length < 2) return out;
  for (const s of statements) for (const l of s.data.lines) { const t = l.text.toUpperCase() + " " + money(Math.abs(l.amount)) + " " + (Math.abs(l.amount) / 100).toFixed(2); if (words.every((w) => t.includes(w))) out.push({ ...l, id: s.id, owner: s.data.owner }); }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/* every line of every statement with what it needs to be counted: MYR, category, month, whose it was */
export function allLines(statements, owners, rules) {
  const out = [];
  for (const s of statements) {
    const o = owners.get(s.data.owner);
    if (!o) continue;
    for (const l of s.data.lines) out.push({ ...l, myr: toMYR(l.amount, o.data), month: monthOf(l.date), card: o.kind === "card", owner: o.id, cat: categoryOf(l, rules, o.kind === "card") });
  }
  return out;
}

/* ---- the analysis ---- */

/** In and out by month. A transfer between his own is neither; money back on a card lowers what went out. */
export function flow(lines, months) {
  return months.map((m) => {
    let inn = 0, out = 0;
    for (const l of lines) {
      if (l.month !== m || l.cat === "Transfer") continue;
      if (l.myr > 0 && !l.card) inn += l.myr; else out -= l.myr;
    }
    return { month: m, in: inn, out: Math.max(0, out) };
  });
}
/** What went out in a month by category, largest first. */
export function spending(lines, month) {
  const by = new Map();
  for (const l of lines) if (l.month === month && l.cat !== "Transfer" && (l.card || l.myr < 0)) by.set(l.cat, (by.get(l.cat) || 0) - l.myr);
  return [...by].map(([cat, cents]) => ({ cat, cents })).filter((x) => x.cents > 0).sort((a, b) => b.cents - a.cents);
}
/** What goes out again and again: the same payee in three months or more, the last of them no older than the month before the newest line. */
export function recurring(lines) {
  const by = new Map(), newest = lines.reduce((m, l) => (l.month > m ? l.month : m), "");
  for (const l of lines) {
    if (l.myr >= 0 || l.cat === "Transfer") continue;
    const k = merchant(l.text);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(l);
  }
  const out = [];
  for (const [name, ls] of by) {
    const months = [...new Set(ls.map((l) => l.month))].sort();
    if (months.length < 3 || months[months.length - 1] < nextMonth(newest, -1)) continue;
    if (ls.length > months.length * 1.5) continue;   /* a shop he goes to often, not a payment that comes round */
    ls.sort((a, b) => (a.date < b.date ? -1 : 1));
    out.push({ name, months: months.length, last: ls[ls.length - 1], cents: -ls[ls.length - 1].myr, cat: ls[ls.length - 1].cat });
  }
  return out.sort((a, b) => b.cents - a.cents);
}
/** What he has less what he owes, on a day. `missing` are the accounts, cards and loans kept by a figure with none by then, which it leaves out. */
export function worth(accounts, cards, loans, statements, day, today = day) {
  let has = 0, owes = 0; const missing = [];
  for (const a of accounts) { const p = figureAt(points(a, statements), day); if (p) has += toMYR(p.cents, a.data); else missing.push(a); }
  for (const c of cards.filter(owing)) { const p = figureAt(points(c, statements), day); if (p) owes += p.cents; else missing.push(c); }
  for (const l of loans) {
    if (!byFigure(l)) { owes += loanOwedAt(l.data, day, today); continue; }
    const p = figureAt(l.data.points || [], day); if (p) owes += p.cents; else missing.push(l);
  }
  return { has, owes, net: has - owes, missing };
}
/** Net worth at each month's end, twelve at most, from the first month when every account has a figure; the last point is today. */
export function worthLine(accounts, cards, loans, statements, today) {
  const firsts = accounts.concat(cards.filter(owing), loans.filter(byFigure)).map((a) => points(a, statements)[0]).filter(Boolean).map((p) => p.date);
  if (!firsts.length) return [];
  const start = monthOf(firsts.reduce((a, b) => (a > b ? a : b))), out = [];
  for (let m = nextMonth(monthOf(today), -11); m <= monthOf(today); m = nextMonth(m)) {
    if (m >= start) out.push({ month: m, net: worth(accounts, cards, loans, statements, endOf(m) < today ? endOf(m) : today, today).net });
  }
  return out;
}
/** What falls due next, soonest first: a card's payment and a loan's instalment within `days`. */
export function dueSoon(cards, loans, statements, today, days) {
  const out = [];
  for (const c of cards.filter(owing)) { const n = cardNow(c, statements, today); if (n.due && n.owed > 0) out.push({ id: c.id, kind: "card", name: c.data.name, date: n.due, cents: n.owed }); }
  for (const l of loans) { const n = loanNow(l.data, today); if (n && n.next) out.push({ id: l.id, kind: "loan", name: l.data.name, date: n.next.date, cents: n.next.interest + n.next.principal }); }
  return out.filter((x) => daysBetween(today, x.date) <= days).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.cents - a.cents));
}
/** A scale a chart can stand on: a round top over the largest figure, in even steps. */
export function scale(max, steps = 4) {
  if (max <= 0) return { top: steps, step: 1 };
  const raw = max / steps, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw - 1e-9);
  return { top: step * steps, step };
}
