/* The pack: what comes in from outside the vault is built again from what the vault knows, or left out, or asked. Every name is invented. */
import test from "node:test";
import assert from "node:assert/strict";
import { make, open, tidy, matchOf, merge, valuesOf } from "../src/app/pack.js";

const T = "2026-12-27", pdf = (s) => new TextEncoder().encode("%PDF-1.4 " + s), acc = (data, more) => ({ ref: "a", kind: "account", data: { name: "Quokka Current", type: "Current", ...data }, ...more });
test("a pack goes round, its files with it, in the order it gives", async () => {
  const items = [acc({ bank: "Quokka Bank", number: "5123 0098 4471", points: [{ date: "2026-11-30", cents: 12345 }] }, { why: "A mail of 01 Dec 2026" })];
  const got = await open(make({ made: T, items, pdfs: [{ file: 0, owner: "a", date: "2026-10-31" }, { file: 1, owner: "a", date: "2026-11-30" }, { file: 2, owner: "zz", date: "x" }] }, [{ name: "oct.pdf", bytes: pdf("oct") }, { name: "nov.pdf", bytes: pdf("nov") }, { name: "oct.pdf", bytes: pdf("two") }]), T);
  assert.deepEqual(got.items[0].data, { name: "Quokka Current", bank: "Quokka Bank", type: "Current", number: "5123 0098 4471", currency: "MYR", note: "", points: [{ date: "2026-11-30", cents: 12345 }] });
  assert.deepEqual([got.items[0].why, got.items[0].lacks, got.dropped], ["A mail of 01 Dec 2026", [], 0]);
  assert.deepEqual(await Promise.all(got.pdfs.map(async (p) => [p.name, p.owner, (await p.blob.text()).slice(9)])), [["oct.pdf", "a", "oct"], ["nov.pdf", "a", "nov"], ["oct (2).pdf", null, "two"]]);
});
test("no pack, one cut short, one too long and a newer one are each told apart", async () => {
  const b = make({ made: T, items: [acc()], pdfs: [] }, [{ name: "x.pdf", bytes: pdf("x") }]), n = b.size, text = await b.arrayBuffer();
  assert.equal(await open(new Blob(["hello, this is no pack"]), T), "none"); assert.equal(await open(new Blob([]), T), "none");
  assert.equal(await open(b.slice(0, n - 1), T), "cut"); assert.equal(await open(b.slice(0, 40), T), "cut"); assert.equal(await open(new Blob([b, "more"]), T), "cut");
  assert.equal(await open(new Blob([Buffer.from(Buffer.from(text).toString("latin1").replace('"v":1', '"v":2'), "latin1")]), T), "newer");
});
test("a file that is no PDF, and an item that is no record, are left out and counted", async () => {
  const got = await open(make({ made: T, items: [acc(), { kind: "keys", data: { name: "x" } }, null, acc({ name: "" }), acc({ currency: "XXX" })], pdfs: [{ file: 0, owner: "a", date: "" }, { file: 9 }] }, [{ name: "x.pdf", bytes: new TextEncoder().encode("<html>") }]), T);
  assert.deepEqual([got.items.length, got.pdfs.length, got.dropped], [1, 0, 6]);
});
test("an account keeps only what the vault knows", () => {
  const d = tidy(acc({ extra: "x", type: "Current", points: [{ date: "2026-12-28", cents: 1 }, { date: "2026-02-30", cents: 1 }, { date: "2026-12-01", cents: -7 }, { date: "2026-11-01", cents: 1.5 }], number: "<b>1" }), T).data;
  assert.deepEqual(d.points, [{ date: "2026-12-01", cents: -7 }]); assert.equal(d.number, ""); assert.ok(!("extra" in d));
  assert.deepEqual(tidy(acc({ type: "Wallet" }), T).lacks, ["its kind"]);
  assert.deepEqual(tidy(acc({ currency: "GBP" }), T).lacks, ["what one GBP is in MYR"]); assert.equal(tidy(acc({ currency: "GBP", rate: 5.6 }), T).data.rate, "5.6");
});
test("no CVV or PIN comes in by a note", () => { for (const w of ["CVV 123", "pin 1234", "her CVC"]) assert.equal(tidy(acc({ note: w }), T).data.note, ""); assert.equal(tidy(acc({ note: "Opinions" }), T).data.note, "Opinions"); });
test("a card's number must check, and its days and limit must stand", () => {
  const card = (data) => tidy({ ref: "c", kind: "card", data: { name: "Wombat", kind: "Credit", network: "Visa", ...data } }, T);
  assert.equal(card({ number: "5555 5555 5555 4444" }).data.number, "5555555555554444"); assert.equal(card({ number: "5555555555554445" }).data.number, ""); assert.equal(card({ number: "4444" }).data.number, "");
  const d = card({ expiry: "13/29", limit: -1, closeDay: 32, dueDay: 7 }).data; assert.deepEqual([d.expiry, d.limit, d.closeDay, d.dueDay], ["", null, null, 7]);
  assert.deepEqual([card({ kind: "Charge" }).lacks, card({ kind: "Charge" }).ask], [["whether it is credit or debit"], ["kind"]]);
  const debit = card({ kind: "Debit", limit: 5, points: [{ date: "2026-12-01", cents: 5 }] }).data; assert.deepEqual(debit.points, []); assert.ok(!("limit" in debit));
});
test("a loan is whole, or says what it lacks", () => {
  const loan = (data) => tidy({ ref: "l", kind: "loan", data: { name: "Car", method: "flat", principal: 6000000, rate: "3", months: 60, first: "2025-01-05", ...data } }, T);
  assert.deepEqual(loan({}).lacks, []); assert.equal(loan({}).data.instalment, 115000);
  assert.deepEqual(loan({ rate: null, first: "soon" }).lacks, ["its rate", "its first instalment's day"]); assert.deepEqual(loan({ method: "reducing", instalment: 100 }).lacks, ["an instalment that pays it off"]);
  const owed = (date) => loan({ method: "reducing", instalment: null, owedOn: { cents: 5, date } }).data.owedOn; assert.deepEqual(owed("2026-01-01"), { cents: 5, date: "2026-01-01" }); assert.equal(owed("2024-01-01"), undefined, "a letter from before the loan");
  assert.deepEqual(valuesOf(loan({ rate: null, months: null })), { name: "Car", method: "flat", principal: "60,000.00", first: "2025-01-05" });
});
test("what is there already is known by its number, or by its name, and never across a currency or a bank", () => {
  const recs = [{ id: "1", kind: "account", data: { name: "Daily", number: "998 4471", bank: "Quokka Bank Berhad" } }, { id: "2", kind: "account", data: { name: "quokka current", number: "" } }, { id: "3", kind: "card", data: { name: "Quokka Current", number: "4471" } }];
  const at = (data, more) => { const got = matchOf({ ...tidy(acc(data), T), ...more }, recs); return got && got.id; };
  assert.equal(at({ number: "4471", bank: "Quokka" }), "1", "the last four, and the same bank"); assert.equal(at({ number: "0009984471", bank: "Wombat Bank" }), "2", "another number of another bank goes by its name");
  assert.equal(at({ name: "Else", number: "4471", bank: "Wombat Bank" }), null, "four figures alone, at another bank"); assert.equal(at({ name: "Else", number: "4471", bank: "Quokka Bank", currency: "GBP", rate: 5 }), null, "another currency");
  assert.equal(at({ name: "Else", number: "5123 0000 4471", bank: "Quokka Bank" }), null, "one that ends alike and is not the same"); assert.equal(at({}), "2"); assert.equal(at({ name: "Daily", number: "0001" }), null, "one name over two numbers is two accounts");
  assert.equal(at({ name: "Else" }, { id: "2" }), "2", "one brought in is known by its id, whatever he has called it since");
  const card = tidy({ ref: "c", kind: "card", tail: "4471", data: { name: "Else", kind: "Credit" } }, T); assert.equal(matchOf(card, recs).id, "3", "a card known by its last four alone"); assert.equal(card.data.number, "");
});
test("a loan known only by what is owed comes in so, and adds its figures", () => {
  const x = tidy({ ref: "l", kind: "loan", out: true, data: { name: "Study", lender: "Billabong", method: "owed", instalment: 5000, dueDay: 40, rate: "3", points: [{ date: "2026-11-30", cents: 700 }] } }, T);
  assert.deepEqual([x.lacks, x.out, x.data], [[], true, { name: "Study", lender: "Billabong", method: "owed", principal: null, instalment: 5000, dueDay: null, security: "", note: "", points: [{ date: "2026-11-30", cents: 700 }] }]);
  const mine = { kind: "loan", data: { name: "Study", method: "owed", principal: null, instalment: null, points: [{ date: "2026-10-31", cents: 800 }] } }; assert.deepEqual(merge(mine, x).news, ["lender", "instalment", "a figure"]);
  const terms = { kind: "loan", data: { name: "Study", lender: "B", method: "reducing", principal: 100000, rate: "5", months: 12, instalment: 8561, first: "2026-11-01" } }; assert.deepEqual(merge(terms, x).data, { ...terms.data, owedOn: { date: "2026-11-30", cents: 700 } });
  const huge = { ...x, data: { ...x.data, points: [{ date: "2026-11-30", cents: 9e9 }] } }; assert.equal(merge(terms, huge), null, "a figure its terms could never pay off is not put on them");
});
test("what stands is never changed: blanks are filled and figures go on days that have none", () => {
  const rec = { id: "1", kind: "account", data: { name: "Mine", bank: "Quokka", type: "Savings", number: "", currency: "MYR", note: "", points: [{ date: "2026-11-01", cents: 5 }] } }, was = JSON.stringify(rec);
  const got = merge(rec, tidy(acc({ bank: "Other", number: "4471", points: [{ date: "2026-11-01", cents: 9 }, { date: "2026-10-01", cents: 8 }, { date: "2026-09-30", cents: 7 }] }), T), new Set(["2026-09-30"]));
  assert.deepEqual(got.data, { ...rec.data, number: "4471", points: [{ date: "2026-10-01", cents: 8 }, { date: "2026-11-01", cents: 5 }] }); assert.deepEqual(got.news, ["number", "a figure"]); assert.equal(JSON.stringify(rec), was);
  assert.equal(merge({ ...rec, data: got.data }, tidy(acc({ bank: "Other", number: "4471" }), T)), null, "a second time it says nothing new");
});
