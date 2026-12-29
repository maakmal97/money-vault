import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/app/model.js";

test("money is read as it is written, and refused where it is not money", () => {
  for (const [t, c] of [["1,234.50", 123450], ["1234.5", 123450], ["0", 0], [".5", 50], ["-12", -1200], ["\u221212.00", -1200], ["(12.00)", -1200], ["12.00-", -1200],
    ["12.00 DR", -1200], ["12.00CR", 1200], ["MYR 12.30", 1230], ["-RM12.30", -1230], ["+5.00", 500], ["1,234,567.89", 123456789], ["-0", 0]]) assert.equal(M.parseMoney(t), c, t);
  for (const t of ["", "abc", "1,23.00", "1.234", "12.3.4", "1 2x", "1234,50", null]) assert.equal(M.parseMoney(t), null, String(t));
  assert.equal(M.money(123456789), "1,234,567.89");
  assert.equal(M.money(-5), "\u22120.05");
  assert.equal(M.amount(-123450), "\u2212MYR 1,234.50");
  assert.equal(M.money(0), "0.00");
});
test("days and months", () => {
  assert.ok(M.isDay("2028-02-29")); assert.ok(!M.isDay("2027-02-29")); assert.ok(!M.isDay("2027-13-01")); assert.ok(!M.isDay("27-01-01"));
  assert.equal(M.addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(M.addMonths("2027-02-28", 1, 31), "2027-03-31");
  assert.equal(M.addMonths("2027-01-15", -13), "2025-12-15");
  assert.equal(M.nextMonth("2026-12"), "2027-01");
  assert.equal(M.endOf("2028-02"), "2028-02-29");
  assert.equal(M.nextDay(31, "2027-02-10"), "2027-02-28");
  assert.equal(M.nextDay(5, "2027-02-05"), "2027-02-05");
  assert.equal(M.nextDay(4, "2027-02-05"), "2027-03-04");
  assert.equal(M.nextDay(31, "2027-01-31"), "2027-01-31");
  assert.equal(M.nextDay(30, "2027-01-31"), "2027-02-28");
  assert.equal(M.showDay("2026-12-05"), "05 Dec 2026");
  assert.equal(M.daysBetween("2026-12-26", "2027-01-05"), 10);
});
const st = (id, owner, from, to, opening, closing, lines) => ({ id, kind: "statement", data: { owner, from, to, opening, closing, lines: lines || [] } });
const acc = (id, pts, more) => ({ id, kind: "account", data: { name: id, currency: "MYR", points: pts, ...more } });

test("the newest figure stands, typed over a statement's on one day", () => {
  const a = acc("a", [{ date: "2026-11-30", cents: 5 }, { date: "2026-12-31", cents: 9 }]), s = [st("s", "a", "2026-12-01", "2026-12-31", 5, 7), st("t", "b", "2027-01-01", "2027-01-31", 1, 1)];
  assert.equal(M.latest(a, s).cents, 9);
  assert.equal(M.latest(acc("a", [{ date: "2026-11-30", cents: 5 }]), s).cents, 7);
  assert.equal(M.latest(acc("z"), s), null);
  assert.deepEqual(M.withPoint([{ date: "2026-11-30", cents: 5 }], "2026-11-30", 6), [{ date: "2026-11-30", cents: 6 }]);
});
test("a reducing loan: a known schedule, to the cent", () => {
  /* 100,000.00 at 6% a year over 12 months: the annuity formula gives 8,606.64 */
  const loan = { principal: 10000000, rate: "6", months: 12, method: "reducing", first: "2026-01-31" };
  loan.instalment = M.instalmentOf(loan);
  assert.equal(loan.instalment, 860665, "8,606.643 taken up to the cent");
  const rows = M.schedule(loan);
  assert.equal(rows.length, 12);
  assert.equal(rows[0].interest, 50000);
  assert.equal(rows[11].left, 0);
  assert.equal(rows.reduce((n, x) => n + x.principal, 0), 10000000);
  assert.equal(rows[1].date, "2026-02-28"); assert.equal(rows[2].date, "2026-03-31");
  const total = rows.reduce((n, x) => n + x.interest, 0);
  assert.ok(Math.abs(total - 327972) <= 12, "3,279.72 of interest: " + total);
  const now = M.loanNow(loan, "2026-06-30");
  assert.equal(now.paid, 6); assert.equal(now.left, 6); assert.equal(now.owed, rows[5].left); assert.equal(now.next.date, "2026-07-31");
  assert.equal(now.interestLeft + now.interestPaid, total);
});
test("a loan the instalment never clears says so, and one with no interest divides", () => {
  assert.equal(M.schedule({ principal: 10000000, rate: "12", months: 12, method: "reducing", first: "2026-01-01", instalment: 100000 }), null);
  const l = { principal: 100000, rate: "0", months: 3, method: "reducing", first: "2026-01-01" };
  l.instalment = M.instalmentOf(l);
  assert.equal(l.instalment, 33334);
  assert.deepEqual(M.schedule(l).map((x) => x.left), [66666, 33332, 0]);
});
test("a flat loan: the whole interest, spread by the rule of 78", () => {
  /* 60,000.00 at 3% flat over 60 months: 9,000.00 of interest, 1,150.00 a month; the first month carries 60 of 1,830 parts */
  const l = { principal: 6000000, rate: "3", months: 60, method: "flat", first: "2026-01-05" };
  l.instalment = M.instalmentOf(l);
  assert.equal(l.instalment, 115000);
  const rows = M.schedule(l);
  assert.equal(rows.length, 60);
  assert.equal(rows[0].interest, Math.round(900000 * 60 / 1830));
  assert.equal(rows.reduce((n, x) => n + x.interest, 0), 900000);
  assert.equal(rows.reduce((n, x) => n + x.principal, 0), 6000000);
  assert.equal(rows[59].left, 0);
  /* half way: the rebate is n(n+1)/N(N+1) of the interest */
  const now = M.loanNow(l, "2028-06-05");
  assert.equal(now.paid, 30);
  assert.equal(now.interestLeft, 900000 - Math.round(900000 * 30 * 91 / 3660));
  assert.equal(M.extra(l, "2026-02-01", 10000), null);
});
test("the lender's own figure is taken from its day on", () => {
  const l = { principal: 10000000, rate: "6", months: 12, method: "reducing", first: "2026-01-31", instalment: 860665, owedOn: { date: "2026-06-30", cents: 3000000 } };
  const now = M.loanNow(l, "2026-07-01");
  assert.equal(now.owed, 3000000);
  assert.equal(now.next.interest, 15000);
  assert.equal(now.left, 4);
  assert.ok(M.loanNow({ ...l, owedOn: { date: "2026-06-30", cents: 0 } }, "2026-07-01").left === 0);
});
test("paying more each month", () => {
  const l = { principal: 10000000, rate: "6", months: 120, method: "reducing", first: "2026-01-01" };
  l.instalment = M.instalmentOf(l);
  const e = M.extra(l, "2026-01-01", 50000);
  assert.ok(e.months > 40 && e.months < 60 && e.interest > 1000000, JSON.stringify(e));
});
test("a statement adds up or says by how much it does not", () => {
  const lines = [{ date: "2026-12-01", text: "a", amount: 1000 }, { date: "2026-12-02", text: "b", amount: -300 }];
  assert.equal(M.check({ opening: 100, closing: 800, lines }, false).off, 0);
  assert.equal(M.check({ opening: 100, closing: 900, lines }, false).off, 100);
  assert.equal(M.check({ opening: 1000, closing: 300, lines }, true).off, 0, "what a card owes falls by what comes in");
  assert.deepEqual([M.check({ opening: 0, closing: 0, lines }).inn, M.check({ opening: 0, closing: 0, lines }).out], [1000, 300]);
  const a = st("1", "a", "2026-12-01", "2026-12-31", 0, 0);
  assert.equal(M.overlap({ owner: "a", from: "2026-12-31", to: "2027-01-30" }, "2", [a]).id, "1");
  assert.equal(M.overlap({ owner: "a", from: "2027-01-01", to: "2027-01-30" }, "2", [a]), null);
  assert.equal(M.overlap(a.data, "1", [a]), null);
});
test("a line's category: his word, then a rule, then a card's payment, then none", () => {
  const rules = [{ has: "KEDAI RIA", cat: "Food" }];
  assert.equal(M.merchant("KEDAI RIA 0231 *12 DEC"), "KEDAI RIA");
  assert.equal(M.merchant("12345"), "12345");
  assert.equal(M.categoryOf({ text: "Kedai Ria #88", amount: -1 }, rules), "Food");
  assert.equal(M.categoryOf({ text: "Kedai Riang", amount: -1 }, rules), M.NONE, "a whole word, not a part of one");
  assert.equal(M.categoryOf({ text: "Kedai Ria", amount: -1, cat: "Travel" }, rules), "Travel");
  assert.equal(M.categoryOf({ text: "PAYMENT RECEIVED", amount: 100 }, [], true), "Transfer");
  assert.equal(M.categoryOf({ text: "PAYMENT RECEIVED", amount: 100 }, [], false), M.NONE);
});
test("flow, spending and what comes round", () => {
  const owners = new Map([["a", acc("a")], ["usd", acc("usd", [], { currency: "USD", rate: "4.5" })], ["c", { id: "c", kind: "card", data: {} }]]);
  const L = (m, text, amount, cat) => ({ date: m + "-05", text, amount, ...(cat ? { cat } : {}) });
  const ms = ["2026-10", "2026-11", "2026-12"], s = ms.map((m, i) => st("s" + i, "a", m + "-01", m + "-28", 0, 0, [L(m, "SALARY", 500000, "Income"), L(m, "RENT " + i, -150000, "Home"), L(m, "TO CARD", -20000, "Transfer")]))
    .concat(st("c1", "c", "2026-12-01", "2026-12-28", 0, 0, [L("2026-12", "SHOES", -30000, "Shopping"), L("2026-12", "SHOES REFUND", 10000, "Shopping"), L("2026-12", "PAYMENT", 20000)]))
    .concat(st("u1", "usd", "2026-12-01", "2026-12-28", 0, 0, [L("2026-12", "BOOKS", -1000, "Shopping")]), st("gone", "deleted", "2026-12-01", "2026-12-28", 0, 0, [L("2026-12", "X", -1)]));
  const lines = M.allLines(s, owners, []);
  assert.deepEqual(M.flow(lines, ms)[2], { month: "2026-12", in: 500000, out: 150000 + 30000 - 10000 + 4500 });
  assert.deepEqual(M.spending(lines, "2026-12"), [{ cat: "Home", cents: 150000 }, { cat: "Shopping", cents: 24500 }]);
  const r = M.recurring(lines);
  assert.deepEqual(r.map((x) => [x.name, x.months, x.cents]), [["RENT", 3, 150000]]);
});
test("a loan with no terms stands at its newest figure, and is missing where it has none", () => {
  const l = { id: "l", kind: "loan", data: { name: "Dingo", method: "owed", points: [{ date: "2026-08-31", cents: 90000 }, { date: "2026-10-31", cents: 80000 }] } }, at = (more, day = "2026-12-26") => M.loanNow({ ...l.data, ...more }, day);
  assert.deepEqual([at({}).owed, at({}, "2026-09-01").owed, at({}, "2026-01-01").owed, at({}).next], [80000, 90000, null, null]);
  assert.deepEqual(at({ instalment: 100000, dueDay: 5 }).next, { date: "2027-01-05", interest: 0, principal: 80000 }, "no more than is owed"); assert.equal(at({ instalment: 100, dueDay: 5, points: [{ date: "2026-08-31", cents: 0 }] }).next, null);
  const w = M.worth([], [], [l, { ...l, data: { name: "x", method: "owed" } }], [], "2026-12-26"); assert.deepEqual([w.owes, w.missing.map((x) => x.data.name)], [80000, ["x"]]);
  assert.deepEqual(M.worthLine([], [], [l], [], "2026-10-31").map((x) => x.month), ["2026-08", "2026-09", "2026-10"]); assert.equal(M.extra(l.data, "2026-12-26", 100), null);
  assert.deepEqual(M.dueSoon([], [{ ...l, data: { ...l.data, instalment: 500, dueDay: 5 } }], [], "2026-12-26", 14).map((x) => x.cents), [500]);
});
test("net worth counts what has a figure and names what has none", () => {
  const a = acc("a", [{ date: "2026-10-31", cents: 100000 }]), b = acc("b", [{ date: "2026-11-15", cents: 1000 }], { currency: "USD", rate: "4.5" }), c = { id: "c", kind: "card", data: { points: [{ date: "2026-11-20", cents: 20000 }], limit: 100000, dueDay: 10 } };
  const w = M.worth([a, b, acc("new")], [c], [], [], "2026-12-26");
  assert.deepEqual([w.has, w.owes, w.net, w.missing.length], [104500, 20000, 84500, 1]);
  const line = M.worthLine([a, b], [c], [], [], "2026-12-26");
  assert.deepEqual(line.map((x) => x.month), ["2026-11", "2026-12"], "from the first month when each has a figure");
  assert.deepEqual(M.worthLine([], [], [], [], "2026-12-26"), []);
  const n = M.cardNow(c, [], "2026-12-26");
  assert.deepEqual([n.owed, n.used, n.left, n.due], [20000, 0.2, 80000, "2027-01-10"]);
  assert.equal(M.dueSoon([c], [], [], "2026-12-26", 14).length, 0);
  assert.equal(M.dueSoon([c], [], [], "2026-12-27", 14).length, 1);
});
test("a chart's scale is round and holds its largest", () => {
  for (const m of [1, 7, 99, 100, 101, 12345, 987654]) { const s = M.scale(m); assert.ok(s.top >= m && s.top <= m * 2.6, m + " " + s.top); }
});
test("a figure counts from its own day", () => {
  const pts = [{ date: "2026-10-01", cents: 1 }, { date: "2026-11-01", cents: 2 }];
  assert.equal(M.figureAt(pts, "2026-09-30"), null); assert.equal(M.figureAt(pts, "2026-10-31").cents, 1); assert.equal(M.figureAt(pts, "2026-11-01").cents, 2);
});
test("a debit card owes nothing, and a loan not yet being paid is owed", () => {
  const card = (kind) => ({ id: kind, kind: "card", data: { name: kind, kind, dueDay: 28, points: kind === "Changed" ? [] : [{ date: "2026-12-01", cents: 5000 }] } });
  const w = M.worth([], [card("Debit"), card("Credit")], [], [], "2026-12-26"); assert.deepEqual([w.owes, w.missing.length], [5000, 0]);
  assert.equal(M.worth([], [{ ...card("Debit"), data: { name: "d", kind: "Debit" } }], [], [], "2026-12-26").missing.length, 0);
  assert.equal(M.dueSoon([card("Debit")], [], [], "2026-12-26", 14).length, 0);
  const l = { id: "l", data: { name: "l", principal: 10000000, rate: "4", months: 120, method: "reducing", first: "2027-06-01" } }; l.data.instalment = M.instalmentOf(l.data);
  assert.equal(M.worth([], [], [l], [], "2026-12-26").owes, 10000000); assert.equal(M.worth([], [], [l], [], "2026-10-31", "2026-12-26").owes, 0, "but not on a day before it began");
});
test("a gap between two statements is seen, a line is found, and a card's number and expiry are read", () => {
  const st = (id, from, to, opening, closing, lines = []) => ({ id, kind: "statement", data: { owner: "a", from, to, opening, closing, lines } }), all = [st("1", "2026-10-01", "2026-10-31", 0, 500, [{ date: "2026-10-04", text: "Kedai Biru", amount: -123450 }]), st("2", "2026-11-01", "2026-11-30", 500, 900, [{ date: "2026-11-04", text: "KEDAI BIRU 2", amount: 900 }]), st("3", "2027-01-01", "2027-01-31", 1000, 1000)];
  assert.equal(M.broken(all[1].data, "2", all), null); assert.equal(M.broken(all[2].data, "3", all).id, "2"); assert.equal(M.broken(all[0].data, "1", all), null);
  assert.deepEqual(M.find(all, "biru kedai").map((l) => l.id), ["2", "1"]); assert.deepEqual(M.find(all, "1,234.50").map((l) => l.id), ["1"]); assert.equal(M.find(all, "1234.5").length, 1); assert.equal(M.find(all, " ").length + M.find(all, "k").length, 0);
  assert.equal(M.runsOut("12/26", "2026-12-26"), 5); assert.equal(M.runsOut("11/26", "2026-12-26"), -26); assert.equal(M.runsOut("", "2026-12-26"), null);
  assert.deepEqual(["4111111111111111", "5555555555554444", "222100", "272099", "272100", "378282246310005", "620000", "353011", "50"].map(M.networkOf), ["Visa", "Mastercard", "Mastercard", "Mastercard", null, "American Express", "UnionPay", "JCB", null]);
  assert.equal(M.parseMoney("600.00+"), 60000); assert.equal(M.parseMoney(".50-"), -50);
});
