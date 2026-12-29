/* A bank's PDF read on the device: real files in several layouts (test/fixtures/make_pdfs.py), then thousands of invented pages. The files the
 * page itself is served are run here, the carried reader included. Every bank, name and figure is invented. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./kit.mjs";
const warn = console.warn; console.warn = () => {}; console.log = ((log) => (...a) => (/^Warning: Cannot (load|polyfill)/.test(a[0]) ? null : log(...a)))(console.log);
const { wordsOf } = await import("../public/pdf.js"), { layout, settle } = await import("../public/layout.js"), CSV = await import("../public/csv.js");
const bytes = (n) => new Uint8Array(readFileSync(join(ROOT, "test/fixtures/pdf", n + ".pdf")));
const why = async (p) => { try { await p; return "read"; } catch (e) { return e.why || String(e); } };
const read = async (n, { year, password } = {}) => layout((await wordsOf(bytes(n), password)).pages, year);
const lines = (p, card = false) => { const r = CSV.lines(p.table, p.shape, false, card); return card && !r.marked ? CSV.lines(p.table, p.shape, true, card) : r; };
const short = (r) => r.lines.map((l) => [l.date, l.amount]);
test.after(() => { console.warn = warn; });

test("debit, credit and balance columns over two pages, with text that runs over and a footer that holds a figure", async () => {
  const g = await read("columns"), r = lines(g.parts[0]);
  assert.equal(g.parts.length, 1, "a balance brought forward is no second account"); assert.equal(r.lines.length, 53);
  assert.deepEqual([g.from, g.to, r.opening, r.closing, r.breaks], ["2026-12-01", "2026-12-31", 520000, 1014845, -1]);
  assert.deepEqual(r.lines[1], { date: "2026-12-02", text: "HOME LOAN INSTALMENT REF 8830021", amount: -210050 });
  assert.equal(r.lines[3].text, "KEDAI RIA 000 KUALA LUMPUR 3.50 KM"); assert.equal(r.lines[52].amount, 131);
  assert.deepEqual(settle(g.parts[0], r.lines, false), { opening: 520000, closing: 1014845, proved: true });
  assert.ok(g.left.some((t) => t.startsWith("Total")), "what was left out is told"); assert.ok(g.digits.includes("4471"));
});
test("a line that is not there is not passed over: nothing is proved, and where it breaks is told", async () => {
  const g = await read("line-missing"), r = lines(g.parts[0]);
  assert.equal(r.lines.length, 52); assert.equal(settle(g.parts[0], r.lines, false).proved, false); assert.equal(r.opening, null); assert.equal(r.lines[r.breaks].text, "KEDAI RIA 003");
});
test("a sign after the amount, two languages, figures under one ringgit", async () => {
  const g = await read("signs"), r = lines(g.parts[0]);
  assert.deepEqual(short(r), [["2026-12-01", 60000], ["2026-12-05", -1250], ["2026-12-05", 50], ["2026-12-19", -118000], ["2026-12-31", -100]]);
  assert.equal(r.lines[0].text, "TRANSFER FROM A/C NURUL INVENTED * Rent share"); assert.equal(settle(g.parts[0], r.lines, false).proved, true); assert.equal(g.to, "2026-12-31");
});
test("under a line, what it was in another money and its fee: figures in the amount column with no balance are no lines of their own", async () => {
  const g = await read("under"), r = lines(g.parts[0]);
  assert.deepEqual(short(r), [["2026-11-01", 3], ["2026-11-03", -2500], ["2026-11-05", -1820], ["2026-11-07", 9000], ["2026-11-15", -21075], ["2026-11-30", -3105]]);
  assert.deepEqual([r.opening, r.closing, r.breaks], [50000, 30503, -1]); assert.deepEqual(settle(g.parts[0], r.lines, false), { opening: 50000, closing: 30503, proved: true });
  assert.ok(r.lines[2].text.includes("USD 4.40") && r.lines[2].text.includes("Fee MYR 0.35"), "and they stay in the line's words");
  assert.ok(!r.lines[5].text.includes("Closing"), "a label is in no line's words");
});
test("a card's: no year on its lines, two days to a line, money back marked CR, the year turning", async () => {
  const g = await read("card"), r = lines(g.parts[0], true);
  assert.deepEqual(short(r), [["2026-12-10", -30000], ["2026-12-14", -8540], ["2026-12-20", 124000], ["2027-01-02", -92500], ["2027-01-03", 6000]]);
  assert.ok(r.lines[1].text.includes("SGD 24.90")); assert.deepEqual(settle(g.parts[0], r.lines, true), { opening: 124000, closing: 125040, proved: true }); assert.equal(g.needYear, false);
});
test("a printer's page in strings of spaces: which way each line went is worked out from the balances, a day at a time", async () => {
  const g = await read("printed"), r = lines(g.parts[0]);
  assert.deepEqual(short(r).map((x) => x[1]), [50000, -12000, -8000, 21055, -3305, -14520]); assert.equal(g.parts[0].unsure.size, 0); assert.equal(settle(g.parts[0], r.lines, false).proved, true);
});
test("two accounts in a file are two, never one", async () => {
  const g = await read("two-accounts"); assert.equal(g.parts.length, 2);
  for (const [i, n, o, c, no] of [[0, 2, 100000, 178500, "4455"], [1, 3, 900000, 851750, "7766"]]) { const r = lines(g.parts[i]); assert.equal(r.lines.length, n); assert.deepEqual(settle(g.parts[i], r.lines, false), { opening: o, closing: c, proved: true }); assert.ok(g.parts[i].head.includes(no)); }
  assert.ok(!g.parts[1].head.includes("4455"));
});
test("newest first, out of a browser's own printer", async () => {
  const r = lines((await read("browser")).parts[0]); assert.deepEqual([short(r)[0], short(r)[3], r.opening, r.closing], [["2026-12-02", 100000], ["2026-12-30", -4590], 26800, 125410]);
});
test("what cannot be told is not told: no year, no way, no columns", async () => {
  let g = await read("bare"); assert.equal(g.needYear, true); assert.equal(lines(g.parts[0]).lines.length, 0, "no line is dated on a guess"); assert.equal(g.parts[0].unsure.size, 3);
  g = await read("bare", { year: 2024 }); assert.deepEqual(lines(g.parts[0]).lines.map((l) => l.date), ["2024-02-27", "2024-02-29", "2024-03-04"]);
  g = await read("member"); assert.equal(g.needYear, true); assert.equal(lines(g.parts[0], true).lines.length, 0, "since when he is a member and the card's last month date no line");
  g = await read("member", { year: 2026 }); assert.deepEqual(short(lines(g.parts[0], true)), [["2026-01-05", -1200], ["2026-01-09", 5000], ["2026-01-14", -3050]]); assert.deepEqual([g.from, g.to, g.year], [null, null, 2026]);
  assert.equal((await read("letter")).parts.length, 0);
});
/* a page whose two lines are dated 05 JAN and 09 JAN, under headings given as text: two spaces or more part two boxes of a row */
const dayMonth = (heads, tx = [["05 JAN", "12.00-", "88.00"], ["09 JAN", "100.00+", "188.00"]]) => { let y = 0; const words = [], row = (cells) => { y += 14; for (const [t, x] of cells) { let x0 = x; for (const w of t.split(" ")) { words.push({ t: w, x0, x1: x0 + w.length * 5, y, h: 10 }); x0 += (w.length + 1) * 5; } } };
  for (const t of heads) row([...t.matchAll(/\S+(?: \S+)*/g)].map((m) => [m[0], 20 + m.index * 5]));
  row([["Date", 20], ["Description", 80], ["Amount", 400], ["Balance", 480]]); for (const [d, a, b] of tx) row([[d, 20], ["GROCER ALPHA", 80], [a, 400], [b, 480]]);
  return words; };
const dated = (...heads) => { const g = layout([dayMonth(heads)]); return [g.needYear, g.to, g.parts[0].table[1][0]]; }, ASKS = [true, null, ""];
test("a year that is another matter's dates no line: he is asked", () => {
  for (const heads of [["PLAIN HEADING"], ["MEMBER SINCE MARCH 2019"], ["CARD VALID THRU DEC 2029"], ["REWARDS AS AT 31 MAR 2021"], ["REWARDS BALANCE AS AT 31 MAR 2021"], ["REWARDS STATEMENT AS AT 31 MAR 2021"], ["REWARDS SUMMARY", "AS AT 31 MAR 2021"], ["REWARDS", "BALANCE AS AT 31 MAR 2021"], ["YOUR REWARDS STATEMENT   MARCH 2021"], ["AS AT 31/01/2026"], ["JANUARY 2026"], ["NEXT STATEMENT DATE: 28/02/2026"],
    ["BANK HAS ATTACHED TERMS OF 01/03/2020"], ["ALIAS OFFER TERMS OF 01/03/2020"], ["PROMOTION 01/01/2021 TO 31/03/2021"], ["PROMOTION 01 JAN - 31 MAR 2021"], ["TERMS OF THE STATEMENT AS AT 01/03/2020"],
    ["PREVIOUS STATEMENT DATE 31/12/2025"], ["TARIKH PENYATA TERDAHULU 31/12/2025"], ["OPENING BALANCE AS AT 31/12/2025"], ["BALANCE AS AT 31/12/2025"], ["STATEMENT DATE  MEMBER SINCE 01/03/2019"], ["STATEMENT DATE", "MEMBER SINCE 01/03/2019"], ["STATEMENT PERIOD FROM 01/01/2026"]]) assert.deepEqual(dated(...heads), ASKS, heads.join(" / "));
  /* the statement named twice, and not the same: neither is taken */
  assert.deepEqual(dated("STATEMENT DATED 31/12/2025", "STATEMENT DATE 31/01/2026"), ASKS);
});
test("what the statement says of itself dates its lines, whatever else the file names", () => {
  for (const heads of [["STATEMENT DATE 31/01/2026"], ["STATEMENT DATED 31/01/2026"], ["DATE OF STATEMENT 31/01/2026"], ["REWARDS POINTS   STATEMENT DATE 31/01/2026"], ["STATEMENT DATE", "TARIKH PENYATA", "31/01/2026"], ["STATEMENT DATE:31/01/2026"], ["TARIKH PENYATA / STATEMENT DATE : 31/01/26"], ["STATEMENT AS AT 31-JAN-2026"], ["PENYATA SETAKAT 31/01/2026"], ["BALANCE AS AT 31/01/2026"], ["BAKI SETAKAT:31/01/2026"], ["STATEMENT FOR JANUARY 2026"], ["JANUARY 2026 STATEMENT"], ["PENYATA BAGI BULAN JANUARI 2026"],
    ["STATEMENT PERIOD 01/01/2026 TO 31/01/2026"], ["STATEMENT PERIOD 01 JAN - 31 JAN 2026"], ["STATEMENT DATE       CARD VALID THRU", "31/01/2026           31/12/2029"], ["BALANCE AS AT 31/12/2025", "BALANCE AS AT 31/01/2026"]]) {
    assert.deepEqual(dated(...heads), [false, /BAGI|FOR|JANUARY 2026 S/.test(heads[0]) ? null : "2026-01-31", "2026-01-05"], heads.join(" / "));
    for (const other of ["MEMBER SINCE MARCH 2019", "CARD VALID THRU DEC 2029", "PROMOTION 01/01/2021 TO 31/03/2021"]) assert.equal(dated(other, ...heads)[2], "2026-01-05", other + " / " + heads.join(" / "));
  }
});
test("a label with nothing said of what it is the date of is asked about, and his year is the one that stands", () => {
  /* since 1.4.1 this one was taken without asking. Alone in its row it may as well be the rewards' day (1.4.3) */
  assert.deepEqual(dated("SETAKAT:31/01/2026"), ASKS);
  const his = (year, ...heads) => { const g = layout([dayMonth(heads)], year); return [g.year, g.from, g.to, g.parts[0].table[1][0]]; };
  assert.deepEqual(his(2026, "SETAKAT:31/01/2026"), [2026, null, "2026-01-31", "2026-01-05"], "once he has said the year, the day it names is its last");
  assert.deepEqual(his(2026, "PROMOTION 01/03/2020 TO 31/03/2020"), [2026, null, null, "2026-01-05"], "and another matter's days go into no field");
  assert.deepEqual(his(2025, "STATEMENT DATE 31/01/2026"), [2025, null, null, "2025-01-05"], "his word stands over what the file was read to say");
  assert.equal(layout([dayMonth(["STATEMENT DATE 31/01/2026"])]).year, 2026, "the year taken is told, so he can see it and change it");
  assert.equal(layout([dayMonth([], [["05/01/2026", "12.00-", "88.00"], ["09/01/2026", "100.00+", "188.00"]])]).bare, false);
});
test("a password, a scan, a broken file: each said as it is", async () => {
  assert.equal(await why(wordsOf(bytes("locked"))), "password"); assert.equal(await why(wordsOf(bytes("locked"), "nope")), "wrong"); assert.equal(lines((await read("locked", { password: "quokka1990" })).parts[0]).lines.length, 53);
  assert.equal(await why(wordsOf(bytes("scan"))), "blank"); assert.equal(await why(wordsOf(new TextEncoder().encode("%PDF-1.4 invented"))), "damaged"); assert.equal(await why(wordsOf(bytes("columns").subarray(0, 900))), "damaged");
  const b = bytes("signs"), n = b.length; await wordsOf(b); assert.equal(b.length, n, "the bytes to be sealed are left whole");
});
test("with no running balance, a page's carried figure is still no second account, and another account's opening is", () => {
  const page = (rows) => rows.flatMap(([a, b, c], i) => [[a, 40], [b, 110], [c, 420 - c.length * 4]].filter(([t]) => t).flatMap(([t, x]) => t.split(" ").reduce((o, w) => [[...o[0], { t: w, x0: x + o[1] * 4, x1: x + (o[1] + w.length) * 4, y: 60 + i * 14, h: 8, apart: o[1] > 0 }], o[1] + w.length + 1], [[], 0])[0]));
  const head = [["Date", "Details", "Amount"]], one = page([...head, ["", "Balance B/F", "100.00"], ["01/12/2026", "FEE", "5.00 DR"], ["", "Balance C/F", "95.00"]]), next = page([...head, ["", "Balance B/F", "95.00"], ["02/12/2026", "PAY", "20.00 CR"], ["", "Closing balance", "115.00"]]), other = page([...head, ["", "Balance B/F", "700.00"], ["02/12/2026", "PAY", "20.00 CR"], ["", "Closing balance", "720.00"]]);
  let g = layout([one, next]); assert.equal(g.parts.length, 1); assert.deepEqual(settle(g.parts[0], lines(g.parts[0]).lines, false), { opening: 10000, closing: 11500, proved: true });
  g = layout([one, other]); assert.deepEqual(g.parts.map((p) => settle(p, lines(p).lines, false).closing), [9500, 72000]);
});
test("where a day's lines share one balance, a line under it with no day and no balance is still a line", () => {
  const page = (rows) => rows.flatMap(([a, b, c, d], i) => [[a, 40], [b, 110], [c, 420 - (c || "").length * 4], [d, 550 - (d || "").length * 4]].filter(([t]) => t).flatMap(([t, x]) => t.split(" ").reduce((o, w) => [[...o[0], { t: w, x0: x + o[1] * 4, x1: x + (o[1] + w.length) * 4, y: 60 + i * 14, h: 8, apart: o[1] > 0 }], o[1] + w.length + 1], [[], 0])[0]));
  const g = layout([page([["Date", "Details", "Amount", "Balance"], ["", "Opening balance", "", "100.00"], ["01/12/2026", "KEDAI RIA", "-10.00"], ["01/12/2026", "FEE", "-5.00", "85.00"], ["", "STAMP", "-2.00"], ["02/12/2026", "PAY", "-3.00", "80.00"], ["", "Closing balance", "", "80.00"]])]);
  assert.deepEqual(lines(g.parts[0]).lines.map((l) => l.amount), [-1000, -500, -200, -300]);
});
/* thousands of pages laid out at random. The one thing that may never be: figures said to add up that are not the statement's own */
test("no page however laid out is said to add up on lines it does not hold", () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }, m = (c) => (Math.abs(c) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let whole = 0, hurt = 0; const N = 3000;
  for (let k = 0; k < N; k++) {
    const style = rnd(4), pitch = 10 + rnd(8), n = 1 + rnd(14), words = [], h = 8, wide = 4; let y = 60, bal = rnd(900000), day = 1 + rnd(5); const opening = bal, truth = [], lose = k % 4 ? -1 : rnd(n);
    const at = (t, x, right) => { let x0 = right ? x - t.length * wide : x; for (const w of t.split(" ")) { words.push({ t: w, x0, x1: x0 + w.length * wide, y: y + rnd(3) / 2 - 0.5, h, apart: x0 > x }); x0 += (w.length + 1) * wide; } };
    at("Statement date 31/12/2026", 40); y += 30; at("Date", 40); at("Details", 110);
    if (style === 0) { at("Debit", 380, 1); at("Credit", 460, 1); } else at("Amount", 420, 1);
    if (style < 3) at("Balance", 550, 1);
    y += pitch; at("Opening balance", 110); at(m(bal), 550, 1);
    for (let i = 0; i < n; i++) {
      const a = (rnd(2) ? 1 : -1) * (1 + rnd(300000)); bal += a; day = Math.min(31, day + rnd(4)); truth.push(a);
      if (i === lose) { hurt++; continue; }      /* a line the page does not show */
      y += pitch; at(String(day).padStart(2, "0") + "/12" + (rnd(2) ? "/2026" : ""), 40); at(["SHOP NO " + rnd(99), "TRANSFER 12.50 USD FEE", "FEE", "PAY TOTAL ENERGIES"][rnd(4)], 110);
      if (style === 0) at(m(a), a < 0 ? 380 : 460, 1); else at(m(a) + (style === 1 ? "" : a < 0 ? " DR" : " CR"), 420, 1);
      if (style < 3 && (style !== 1 || rnd(3))) at(m(bal) + (bal < 0 ? "DR" : ""), 550, 1);
      if (!rnd(4)) { y += pitch - 2; at("MORE WORDS", 112); }
    }
    y += pitch; at("Closing balance", 110); at(m(bal) + (bal < 0 ? "DR" : ""), 550, 1);
    const g = layout([words]), p = g.parts[0]; if (!p) continue;
    const r = lines(p), same = JSON.stringify(r.lines.map((l) => l.amount)) === JSON.stringify(truth), proved = !p.unsure.size && settle(p, r.lines, false).proved;
    assert.ok(!proved || same, "page " + k + ": " + JSON.stringify([truth, r.lines.map((l) => l.amount), opening, bal]));
    if (same && proved) whole++;
  }
  assert.ok(whole > (N - hurt) * 0.95, "and most are read whole: " + whole + " of " + (N - hurt));
});
