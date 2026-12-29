/* The seals, run as they ship. Each thing a seal binds is changed on its own, and must stop it opening. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/app/crypto.js";

const raw = C.random(32), vault = C.newId(), v = await C.openVault(vault, raw);
const flip = (b64) => { const u = C.b64d(b64); u[0] ^= 1; return C.b64e(u); };

test("a record opens as it was sealed, and only as itself", async () => {
  const id = C.newId(), row = await C.sealRecord(v, id, 3, "card", { name: "A card", number: "4111111111111111" });
  assert.deepEqual(await C.openRecord(v, row), { id, rev: 3, kind: "card", data: { name: "A card", number: "4111111111111111" } });
  await assert.rejects(C.openRecord(v, { ...row, id: C.newId() }), "another id");
  await assert.rejects(C.openRecord(v, { ...row, rev: 2 }), "another revision");
  await assert.rejects(C.openRecord(v, { ...row, ct: flip(row.ct) }), "a changed byte");
  await assert.rejects(C.openRecord(v, { ...row, iv: flip(row.iv) }), "another iv");
  await assert.rejects(C.openRecord(await C.openVault(C.newId(), raw), row), "another vault, the same key");
  await assert.rejects(C.openRecord(await C.openVault(vault, C.random(32)), row), "another key");
  assert.equal(C.b64d(row.ct).length % C.PAD, 16, "padded to whole blocks and a tag");
  assert.ok(!JSON.stringify(row).includes("card"), "the kind is inside the seal");
});
test("no two seals share an iv, and the keys cannot be read out", async () => {
  const id = C.newId(), a = await C.sealRecord(v, id, 1, "x", {}), b = await C.sealRecord(v, id, 1, "x", {});
  assert.notEqual(a.iv, b.iv); assert.notEqual(a.ct, b.ct);
  for (const k of [v.rec, v.idx, v.file]) { assert.equal(k.extractable, false); await assert.rejects(crypto.subtle.exportKey("raw", k)); }
});
test("records, index and files each have a key of their own", async () => {
  const id = C.newId(), f = await C.sealFile(v, id, new Uint8Array([1, 2, 3]));
  assert.deepEqual([...(await C.openFile(v, id, f))], [1, 2, 3]);
  await assert.rejects(C.openFile(v, C.newId(), f), "another id");
  await assert.rejects(C.openFile({ ...v, file: v.rec }, id, f), "the records' key");
  const i = await C.sealIndex(v, { n: 7, recs: {} });
  assert.equal((await C.openIndex(v, i)).n, 7);
  await assert.rejects(C.openIndex(v, { ...i, n: 8 }), "another number");
  await assert.rejects(C.openIndex({ ...v, idx: v.rec }, i), "the records' key");
});
test("the passphrase opens its wrap, spelt as a phone spells it, and nothing else does", async () => {
  const w = await C.wrap(vault, raw, "pass", "one two three four five six");
  assert.equal(w.iter, 600000);
  assert.deepEqual(await C.unwrap(vault, w, "  One two  THREE four five six "), raw);
  assert.equal(await C.unwrap(vault, w, "one two three four five seven"), null);
  assert.equal(await C.unwrap(C.newId(), w, "one two three four five six"), null, "another vault");
  assert.equal(await C.unwrap(vault, { ...w, id: C.newId() }, "one two three four five six"), null, "another wrap's id");
  await assert.rejects(C.unwrap(vault, { ...w, iter: 1000 }, "one two three four five six"), /stretch/, "a wrap made cheap to guess is refused");
  await assert.rejects(C.unwrap(vault, { ...w, iter: 1e9 }, "one two three four five six"), /stretch/, "and one that would hang the phone");
});
test("a paper key goes to paper and back, and a slip of the hand is caught", async () => {
  for (let i = 0; i < 40; i++) {
    const k = C.random(32), t = await C.paperText(k);
    assert.match(t, /^([0-9A-HJKMNP-TV-Z]{4} ){13}[0-9A-HJKMNP-TV-Z]{4}$/);
    assert.deepEqual(await C.paperBytes(t), k);
    assert.deepEqual(await C.paperBytes(t.toLowerCase().replace(/ /g, "-").replace(/0/g, "o").replace(/1/g, "l")), k);
    const at = i % 56, s = t.replace(/ /g, ""), c = s[at] === "7" ? "8" : "7";
    assert.equal(await C.paperBytes(s.slice(0, at) + c + s.slice(at + 1)), null, "one wrong letter at " + at);
  }
  assert.equal(await C.paperBytes("7K2M"), null);
  assert.equal(await C.paperBytes(""), null);
  const k = C.random(32), w = await C.wrap(vault, raw, "paper", k);
  assert.deepEqual(await C.unwrap(vault, w, k), raw);
  assert.equal(await C.unwrap(vault, w, C.random(32)), null);
});
test("a passkey's wrap is bound to its credential", async () => {
  const prf = C.random(32), w = await C.wrap(vault, raw, "passkey", prf, { cred: "abc", salt: C.b64e(C.random(32)), label: "A phone" });
  assert.deepEqual(await C.unwrap(vault, w, prf), raw);
  assert.equal(await C.unwrap(vault, { ...w, cred: "abd" }, prf), null);
  assert.equal(await C.unwrap(vault, { ...w, kind: "paper" }, prf), null);
});
test("the check value is the vault's and the key's", async () => {
  assert.equal(await C.checkOf(vault, raw), await C.checkOf(vault, raw));
  assert.notEqual(await C.checkOf(vault, raw), await C.checkOf(vault, C.random(32)));
  assert.notEqual(await C.checkOf(vault, raw), await C.checkOf(C.newId(), raw));
});
test("words are drawn off the whole list, evenly", () => {
  const list = Array.from({ length: 7772 }, (_, i) => "w" + i), got = C.drawWords(list, 20000);
  assert.ok(got.every((w) => list.includes(w)));
  assert.ok(new Set(got).size > 6500);
  const low = got.filter((w) => +w.slice(1) < 3886).length;
  assert.ok(Math.abs(low - 10000) < 500, "half from each half: " + low);
  /* a list that divides 65,536 badly shows a draw that is not thrown away: the first 25,536 of 40,000 would come up twice as often */
  const long = Array.from({ length: 40000 }, (_, i) => i), front = C.drawWords(long, 5000).filter((i) => i < 25536).length;
  assert.ok(Math.abs(front - 3192) < 250, "as often as any other: " + front);
});
