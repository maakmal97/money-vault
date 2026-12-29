import { test } from "node:test";
import assert from "node:assert/strict";
import { rows, parseDay, guess, lines } from "../src/app/csv.js";

test("cells: quotes, doubled quotes, a line break inside, other separators", () => {
  assert.deepEqual(rows('\uFEFFa,"b, c","d ""e"""\r\n1,"two\nlines",3\n\n'), [["a", "b, c", 'd "e"'], ["1", "two\nlines", "3"]]);
  assert.deepEqual(rows("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(rows("a\tb\n1\t2,3"), [["a", "b"], ["1", "2,3"]]);
});
test("days as banks write them", () => {
  for (const [t, d] of [["05/12/2026", "2026-12-05"], ["5-12-26", "2026-12-05"], ["05 Dec 2026", "2026-12-05"], ["05-DEC-26", "2026-12-05"], ["5 Disember 2026", "2026-12-05"], ["2026-12-05", "2026-12-05"],
    ["2026-12-05T10:00:00", "2026-12-05"], ["20261205", "2026-12-05"], ["05/12/2026 14:20", "2026-12-05"], ["12/25/2026", null], ["31/02/2026", null], ["Total", null], ["", null]]) assert.equal(parseDay(t), d, t);
  assert.equal(parseDay("12/25/2026", true), "2026-12-25");
});
test("debit and credit columns with a running balance", () => {
  const t = rows("Meridian Bank\nAccount,1234\nTransaction Date,Description,Debit,Credit,Balance\n01/12/2026,SALARY,,\"5,000.00\",\"6,000.00\"\n03/12/2026,RENT,1500.00,,4500.00\n,Total,1500.00,5000.00,\n"), g = guess(t);
  assert.deepEqual([g.head, g.date, g.text, g.out, g.in, g.balance, g.amount], [3, 0, 1, 2, 3, 4, -1]);
  const r = lines(t, g);
  assert.deepEqual(r.lines, [{ date: "2026-12-01", text: "SALARY", amount: 500000 }, { date: "2026-12-03", text: "RENT", amount: -150000 }]);
  assert.deepEqual([r.opening, r.closing, r.skipped.length], [100000, 450000, 1]);
});
test("one amount column, newest first, months first, a card's plus for a purchase", () => {
  const t = rows("Date,Merchant,Amount\n12/25/2026,SHOES,300.00\n12/03/2026,PAYMENT,-200.00"), g = guess(t);
  assert.equal(g.monthFirst, true);
  assert.deepEqual(lines(t, g, true).lines, [{ date: "2026-12-03", text: "PAYMENT", amount: 20000 }, { date: "2026-12-25", text: "SHOES", amount: -30000 }]);
});
test("no heads at all", () => {
  const t = rows("01/12/2026,KEDAI RIA,-12.50,100.00\n02/12/2026,BUS FARE,-2.50,97.50"), g = guess(t);
  assert.deepEqual([g.head, g.date, g.text, g.amount, g.balance], [0, 0, 1, 2, 3]);
  const r = lines(t, g);
  assert.deepEqual([r.opening, r.closing], [11250, 9750]);
});
test("a balance that does not follow its lines is not taken for the statement's", () => {
  const t = rows("Date,Description,Amount,Balance\n01/12/2026,A,-10.00,90.00\n02/12/2026,B,-10.00,99.00"), r = lines(t, guess(t));
  assert.deepEqual([r.opening, r.closing], [null, null]);
});
test("a file that is not a statement reads as no lines", () => {
  const t = rows("hello\nworld"), r = lines(t, guess(t));
  assert.equal(r.lines.length, 0);
});
test("CR and DR say which way a line went, whatever the switch says", () => {
  const card = rows("Date,Merchant,Amount\n03/12/2026,SHOES,300.00\n05/12/2026,PAYMENT,200.00CR\n06/12/2026,BOOKS,80.00"), g = guess(card), r = lines(card, g, false, true);
  assert.deepEqual(r.lines.map((l) => l.amount), [-30000, 20000, -8000]); assert.equal(r.marked, true);
  const dr = rows("Date,Description,Amount\n03/12/2026,PAY,300.00\n05/12/2026,RENT,200.00 DR"); assert.deepEqual(lines(dr, guess(dr), false, false).lines.map((l) => l.amount), [30000, -20000]);
  for (const head of ["DR/CR", "Debit/Credit", "Type"]) {
    const t = rows("Date,Description,Amount," + head + "\n03/12/2026,PAY,300.00,CR\n05/12/2026,RENT,200.00,DR\n06/12/2026,FOOD,20.00,DR"), k = guess(t);
    assert.deepEqual([k.amount, k.mark], [2, 3], head); assert.deepEqual(lines(t, k, false, false).lines.map((l) => l.amount), [30000, -20000, -2000], head);
  }
});
test("balances are filled in only where the file proves them", () => {
  const one = rows("Date,Description,Amount,Balance\n01/12/2026,RENT,10.00,90.00"), r = lines(one, guess(one)); assert.deepEqual([r.lines.length, r.opening, r.closing], [1, null, null]);
  const owed = rows("Date,Description,Amount,Balance\n01/12/2026,A,10.00,110.00\n02/12/2026,B,-60.00,50.00");
  assert.deepEqual([lines(owed, guess(owed), true, true).opening, lines(owed, guess(owed), true, true).closing], [10000, 5000], "a card's: a purchase raises what is owed");
  assert.equal(lines(owed, guess(owed), true, false).opening, null, "and no account's");
});
