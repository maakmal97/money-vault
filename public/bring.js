/* bring.js: a pack, on the screen. What is in it is shown record by record against what the vault holds; the ones he leaves in go into it in
 * one write. Its statements are then opened one at a time in the statement's own form, where he holds the lines against the PDF.
 * The pack is held in memory only, and forgotten when the vault locks: what is done is told from the vault itself, so it can be chosen again. */
import * as S from "./store.js?v=be1ecb2d3b59";
import * as M from "./model.js?v=be1ecb2d3b59";
import * as P from "./pack.js?v=be1ecb2d3b59";
import { newId } from "./crypto.js?v=be1ecb2d3b59";
import { h, icon, pill, toast, notice, basis, list, row, quiet, plate, plateRow, amount } from "./dom.js?v=be1ecb2d3b59";
import { sheet, shut, here } from "./sheet.js?v=be1ecb2d3b59";
import { words } from "./say.js?v=be1ecb2d3b59";
import { account, card, loan, refresh } from "./edit.js?v=be1ecb2d3b59";
import { statement } from "./statement.js?v=be1ecb2d3b59";
import { today, statements } from "./places.js?v=be1ecb2d3b59";

let held = null;      /* {made, items (each with the id it would be kept under), pdfs, dropped, out: Set of items left out, tap, pass, busy, said} */
export const forget = () => { held = null; };
const many = (n, w) => n + " " + w + (n === 1 ? "" : "s"), NAMES = { account: "Account", card: "Card", loan: "Loan" }, FORMS = { account, card, loan };
const closed = (id) => new Set(statements().filter((s) => s.data.owner === id).map((s) => s.data.to));

/* where each record of it stands against the vault, worked out afresh each time it is shown. One the pack speaks of twice is one record: the
 * second adds to what the first left. `puts` is the write that would bring in all that is not left out, each record in it once. */
function standing() {
  const recs = [...S.all("account"), ...S.all("card"), ...S.all("loan")], moved = new Map();
  const at = held.items.map((x) => {
    const rec = P.matchOf(x, recs), adds = rec ? P.merge(rec, x, closed(rec.id)) : null, is = rec ? (adds ? "adds" : "same") : x.lacks.length ? "asks" : "new";
    if ((is === "adds" || is === "new") && !held.out.has(x)) {
      const next = rec ? { ...rec, data: adds.data } : { id: x.id, rev: 0, kind: x.kind, data: x.data };
      if (rec) recs[recs.indexOf(rec)] = next; else recs.push(next);
      moved.set(next.id, next);
    }
    return { x, rec, adds, is };
  });
  return { at, puts: [...moved.values()].map((r) => ({ id: r.id, kind: r.kind, data: r.data, on: r.rev })) };
}
const ownerOf = (p) => { const x = held.items.find((i) => i.ref === p.owner), rec = x && P.matchOf(x, S.all(x.kind)); return rec ? rec.id : null; };
const done = (p) => S.all("statement").some((s) => s.data.file && s.data.file.name === p.name && s.data.file.size === p.size);
const left = () => (held ? held.pdfs.filter((p) => !done(p)) : []);
const shown = () => !!document.querySelector("#sheet[open] [data-pack]");

/** The way in to it: a file chosen, read, and shown. */
export function bring() {
  if (held) return review();
  const say = h("div", { class: "vault-block" }), input = h("input", { class: "amb-vh", type: "file", "aria-label": "Choose the pack", change: async () => {
    const f = input.files[0]; input.value = "";
    if (!f) return;
    say.replaceChildren(h("p", { class: "amb-empty", role: "status" }, "Reading the pack"));
    let got = "none";
    try { got = await P.open(f, today()); } catch (e) { /* it is told as no pack */ }
    if (!S.isOpen() || !say.isConnected) return;
    if (typeof got === "string") return say.replaceChildren(notice(...{ none: ["That is not a pack.", " A pack's name ends in .pack."], cut: ["That pack is not whole.", " Part of it was lost on the way. Save it to this phone again."], newer: ["That pack is newer than this page.", " Close the vault, open it again and try once more."] }[got], true));
    held = { ...got, items: got.items.map((x) => ({ ...x, id: newId() })), out: null, tap: null, pass: "", busy: false, said: "" };
    held.out = new Set(held.items.filter((x) => x.out));
    review();
  } });
  sheet({ title: "Bring in a pack", body: [h("p", { class: "vault-note" }, "One file with many records and statements in it. It is read here, on this device, and you see each record before it is sealed."),
    h("label", { class: "amb-drop" }, icon("upload"), h("span", { class: "amb-drop__title" }, "Choose the pack"), h("span", { class: "amb-drop__hint" }, "A file ending in .pack"), input), say] });
}

function details(x) {
  const d = x.data, code = d.currency || "MYR", on = (p) => M.showDay(p.date), rows = [["Bank", d.bank || d.issuer || d.lender], ["Kind", d.type || (x.kind === "card" ? [d.kind, d.network].filter(Boolean).join(", ") : "")], ["Number", d.number || (x.tail ? "Ends " + x.tail.slice(-4) : "")], ["Expires", d.expiry],
    ["Limit", d.limit ? amount(d.limit) : ""], ["Closes on day", d.closeDay], ["Due on day", d.dueDay], ["Borrowed", d.principal ? amount(d.principal) : ""], ["Rate", d.rate ? (x.kind === "loan" ? d.rate + "% p.a." + (d.method ? ", " + (d.method === "flat" ? "flat" : "on what is owed") : "") : "MYR " + d.rate + " to one " + code) : ""], ["Instalments", d.months], ["Terms", d.method === "owed" ? "Not known: kept by what is owed" : ""],
    ["Instalment", d.instalment ? amount(d.instalment) : ""], ["First on", d.first ? M.showDay(d.first) : ""], ["Owed", d.owedOn ? amount(d.owedOn.cents) + " on " + on(d.owedOn) : ""], ["Secured on", d.security],
    ...(d.points || []).map((p) => [(x.kind !== "account" ? "Owed on " : "Balance on ") + on(p), amount(p.cents, code)]), ["Note", d.note]];
  return plate(rows.filter(([, v]) => v).map(([k, v]) => plateRow(k, String(v))));
}

/** What is in the pack, and what is left to do with it. */
export function review() {
  if (!held) return bring();
  const { at, puts } = standing(), of = (is) => at.filter((s) => s.is === is), wait = left();
  const again = (x) => { if (held.busy) return; held.tap = held.tap === x ? null : x; const top = document.getElementById("sheet").scrollTop; review(); document.getElementById("sheet").scrollTop = top; const b = document.querySelector("[data-first]"); if (b) b.focus({ preventScroll: true }); };
  const line = (s) => {
    const { x, adds } = s, out = held.out.has(x), sub = NAMES[x.kind] + (s.is === "adds" ? ", adds " + adds.news.join(", ") + (s.rec.data.name === x.data.name ? "" : " to " + s.rec.data.name) : s.is === "asks" ? ", needs " + x.lacks.join(", ") : "");
    if (held.tap !== x) return row({ click: () => again(x), title: x.data.name, sub, trail: s.is === "asks" ? "Finish it" : s.is === "same" ? "Here" : out ? "Left out" : "Goes in" });
    const set = (go) => () => { if (go) held.out.delete(x); else held.out.add(x); again(x); };
    return h("li", { class: "vault-block vault-open" }, h("p", { class: "vault-note" }, x.data.name + ". " + sub + "."), details(x), x.why ? basis(x.why) : null, h("div", { class: "vault-acts" },
      ...(s.is === "asks" ? [pill("Finish it", () => FORMS[x.kind](null, { id: x.id, values: P.valuesOf(x), ask: x.ask }), "sm", { "data-first": "" })] : s.is === "same" ? [] : [pill("Bring it in", set(true), "sm" + (out ? " quiet" : ""), { "data-first": "" }), pill("Leave it out", set(false), "sm" + (out ? "" : " quiet"))]), pill("Done", () => again(x), "sm quiet")));
  };
  const part = (head, xs) => (xs.length ? [quiet(head), list(xs.map(line), head)] : []), say = h("p", { class: "amb-field__error", role: "alert", hidden: !held.said }, held.said);
  const all = !wait.length && !held.dropped && at.every((s) => s.is === "same");
  sheet({ title: "What is in the pack", body: [
    !all ? h("p", { class: "vault-note", "data-pack": "" }, "Tap one to see what it says and where it came from.") : h("div", { "data-pack": "" }, notice("All of it is in the vault.", " Delete the pack from this phone: unlike the vault, it is not sealed.")),
    say, held.dropped ? notice(many(held.dropped, "thing") + " in it could not be read and " + (held.dropped === 1 ? "was" : "were") + " left out.", "", true) : null,
    part("New", of("new")), part("Adds to what is here", of("adds")), part("Needs you", of("asks")),
    held.pdfs.length ? [quiet("Statements"), list(held.pdfs.map((p) => { const d = done(p); return row({ click: d ? null : () => give(p), title: p.name.replace(/\.pdf$/i, ""), sub: p.date ? M.showDay(p.date) : null, trail: d ? "Here" : "Open it" }); }), "Statements"),
      wait.length && puts.length ? basis("Bring the records in first, so that each statement has its account to stand under.") : null] : null,
    part("Already here", of("same"))].flat(3),
  foot: [puts.length ? pill(held.busy ? "Saving" : "Bring in " + many(puts.length, "record"), async () => {
    const pack = held;
    if (pack.busy) return;
    pack.busy = true; pack.said = ""; pack.tap = null; review();
    try { await S.save({ puts }); if (S.isOpen()) toast(many(puts.length, "record") + " brought in"); }
    catch (e) { pack.said = e && e.code === "clash" ? "The vault was changed on another device a moment ago. This is how it stands now: look, then bring them in." : words(e); }
    pack.busy = false;
    if (!S.isOpen() || held !== pack) return;
    refresh();
    if (shown()) review();      /* he may have gone on to something else meanwhile: that is left alone */
    else if (pack.said) toast("The pack's records were not brought in");
  }, "block", held.busy ? { "aria-disabled": "true" } : undefined) : wait.length ? pill("Add the first statement", () => give(wait[0]), "block") : null, pill("Close", () => shut(), "quiet block")].filter(Boolean) });
}
/* a statement of the pack in the statement's own form, with a password that opened an earlier one tried first */
async function give(p) {
  const pack = held, mine = here(); let bytes = null;
  if (pack.busy) return;
  try { bytes = await p.blob.arrayBuffer(); } catch (e) { /* the phone let go of the file */ }
  if (!S.isOpen() || held !== pack || here() !== mine) return;
  if (!bytes) { forget(); refresh(); return toast("The phone let go of the pack. Choose it again"); }
  if (!S.all("account").length && !S.all("card").length) return toast("Bring in its account first");
  const owner = ownerOf(p);
  statement(null, { owner: owner || undefined, ask: owner ? [] : ["owner"], given: { file: new File([bytes], p.name, { type: "application/pdf" }), pass: pack.pass, opened: (word) => { pack.pass = word; } } });
}
/** Said on the statements' screen while some of the pack's are not in yet. */
export function waiting() {
  const ps = left();
  return ps.length ? notice(many(ps.length, "statement") + " of the pack " + (ps.length === 1 ? "is" : "are") + " not in yet.", " The next is " + ps[0].name.replace(/\.pdf$/i, "") + ".", false, [pill("Add the next", () => give(ps[0]), "sm"), pill("See the pack", review, "sm quiet")]) : null;
}
