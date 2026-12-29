/* edit.js: the forms. Each opens over what stands, checks what was typed, and writes one commit. A new record's id is made as its
 * form opens, so a save sent twice (a phone that lost its signal half way) is one record, never two. */
import * as S from "./store.js?v=6e683a281572";
import * as M from "./model.js?v=6e683a281572";
import { newId } from "./crypto.js?v=6e683a281572";
import { h, $, pill, toast, notice, amount } from "./dom.js?v=6e683a281572";
import { form, reader, asMoney, sheet, shut, here } from "./sheet.js?v=6e683a281572";
import { tell, words } from "./say.js?v=6e683a281572";
import { statement } from "./statement.js?v=6e683a281572";
import { today, ownerName, statements, rules, period } from "./places.js?v=6e683a281572";

let after = () => {}, redraw = () => {};
export const wireEdits = (f, g) => { after = f; redraw = g; };
/** What stands behind a sheet drawn again, after a write that was no form's. */
export const refresh = () => redraw();
const PLACE = { account: "accounts", card: "cards", loan: "loans", statement: "statements" };
/* write, shut the form, show what was written */
export async function put(kind, id, data, said, at, more, mine = here()) {
  await write({ puts: [{ id, kind, data, on: at.rev }], ...(more || {}) }, () => { at.rev = revNow(id); });
  if (!S.isOpen()) return;     /* it locked on the way: it landed, and nothing of it is said over the lock */
  shut(mine); toast(said); after("#/" + PLACE[kind] + "/" + id);
}
const revNow = (id) => (S.get(id) || { rev: 0 }).rev;
/* a clash shows what stands now behind the form, and a second save is then his to make over it */
async function write(change, clashed) {
  try { return await S.save(change); } catch (e) { if (e && e.code === "clash") { if (clashed) clashed(); redraw(); } return tell(Promise.reject(e)); }
}
/* what a form does not show, taken from the record as it stands at the save and never from when the form was opened */
export const standing = (id, d) => (S.get(id) || { data: d }).data;
/* no note anywhere may hold a card's CVV or PIN */
export const clean = (r, v) => { if (M.SECRET.test(v.note)) r.bad("note", "Keep the CVV and the PIN out of here. Say it another way if this is not one."); return v.note.trim(); };
const days = (n) => Array.from({ length: n }, (_, i) => [String(i + 1), String(i + 1)]);
const same = (xs) => xs.map((x) => [x, x]);
export const note = (d) => ({ name: "note", label: "Note", type: "note", value: d.note });

/* the revision a form was opened on; one opened again after a lock keeps the one it had */
export const opened = (rec, again) => ({ rev: again && again.on !== undefined ? again.on : rec ? rec.rev : 0 });

/* ---- accounts ---- */
export function account(rec, again) {
  const d = rec ? rec.data : {}, id = rec ? rec.id : (again && again.id) || newId(), at = opened(rec, again);
  form({ title: rec ? "Edit " + d.name : "Add an account", draft: { form: "account", id, edit: !!rec, on: at.rev, ask: again && again.ask }, values: again && again.values, ask: again && again.ask,
    fields: [
      { name: "name", label: "Name", type: "text", value: d.name, need: true, hint: "What you call it" },
      { name: "bank", label: "Bank or wallet", type: "text", value: d.bank },
      { name: "type", label: "Kind", type: "select", value: d.type, options: same(M.TYPES) },
      { name: "number", label: "Account number", type: "digits", value: d.number, max: 34, hint: "Hidden until you tap it" },
      { name: "currency", label: "Currency", type: "select", value: d.currency || "MYR", options: same(M.CODES) },
      { name: "rate", label: "One of it in MYR", type: "rate", value: d.rate, hint: "Typed by you: the vault looks nothing up", when: (v) => v.currency !== "MYR" },
      ...(rec ? [] : [{ name: "balance", label: "Balance today", type: "money", hint: "Leave it empty if a statement will bring it" }]),
      note(d)],
    read(v) {
      const r = reader(v), data = { name: r.text("name", "Give it a name."), bank: r.text("bank"), type: v.type, number: v.number.replace(/\s+/g, " ").trim(), currency: v.currency, note: clean(r, v), points: d.points || [] };
      if (v.currency !== "MYR") { data.rate = r.rate("rate", "Say what one is in MYR."); if (data.rate && !(Number(data.rate) > 0)) r.bad("rate", "More than nothing."); }
      const b = rec ? null : r.money("balance");
      if (b !== null) data.points = M.withPoint(data.points, today(), b);
      return r.done(data);
    },
    save: (data) => put("account", id, rec ? { ...data, points: standing(id, d).points || [] } : data, rec ? "Saved" : data.name + " added", at) });
}
/** A figure on a day: what an account holds, what a card or a loan kept by its figures owes. */
export function point(rec, again) {
  const card = rec.kind !== "account", at = M.latest(rec, statements());
  form({ title: card ? "What " + rec.data.name + " owes" : "Balance of " + rec.data.name, draft: { form: "point", id: rec.id }, values: again && again.values,
    fields: [{ name: "cents", label: (card ? "Owed" : "Balance") + ", " + (rec.data.currency || "MYR"), type: "money", need: true, hint: at ? "Last: " + amount(at.cents, rec.data.currency) + " on " + M.showDay(at.date) : null }, { name: "date", label: "On", type: "date", value: today(), need: true }],
    read(v) { const r = reader(v), c = r.money("cents", { need: "Type the figure." }), on = r.day("date", "Choose the day."); if (on && on > today()) r.bad("date", "That day has not come."); return r.done({ date: on, cents: c }); },
    save: (p) => { const now = S.get(rec.id); if (!now) throw "It was deleted on another device."; return put(rec.kind, rec.id, { ...now.data, points: M.withPoint(now.data.points, p.date, p.cents) }, "Saved", { rev: now.rev }); } });
}

/* ---- cards ---- */
export function card(rec, again) {
  const d = rec ? rec.data : {}, id = rec ? rec.id : (again && again.id) || newId(), at = opened(rec, again), credit = (v) => v.kind === "Credit"; let typed = d.number || "";
  form({ title: rec ? "Edit " + d.name : "Add a card",
    /* the number says its network; he may still choose another after */
    onInput: (v, api) => { if (!api || v.number === typed) return; typed = v.number; const n = M.networkOf(typed); if (n) api.set("network", n); }, draft: { form: "card", id, edit: !!rec, on: at.rev, ask: again && again.ask }, values: again && again.values, ask: again && again.ask,
    fields: [
      { name: "name", label: "Name", type: "text", value: d.name, need: true, hint: "What you call it" },
      { name: "issuer", label: "Bank", type: "text", value: d.issuer },
      { name: "kind", label: "Kind", type: "pair", value: d.kind || "Credit", options: [["Credit", "Credit"], ["Debit", "Debit"]] },
      { name: "network", label: "Network", type: "select", value: d.network || "Visa", options: same(M.NETWORKS) },
      { name: "number", label: "Card number", type: "digits", value: d.number, max: 23, hint: "Hidden until you tap it. Never type the CVV or the PIN anywhere here" },
      { name: "expiry", label: "Expires, MM/YY", type: "text", value: d.expiry, max: 5 },
      { name: "limit", label: "Limit, MYR", type: "money", value: asMoney(d.limit), when: credit },
      ...(rec ? [] : [{ name: "owed", label: "Owed today, MYR", type: "money", when: credit }]),
      { name: "closeDay", label: "Statement closes on day", type: "select", value: d.closeDay || "", options: [["", "Not set"], ...days(31)], when: credit },
      { name: "dueDay", label: "Payment due on day", type: "select", value: d.dueDay || "", options: [["", "Not set"], ...days(31)], when: credit },
      note(d)],
    read(v) {
      const r = reader(v), n = v.number.replace(/[\s-]+/g, ""), data = { name: r.text("name", "Give it a name."), issuer: r.text("issuer"), kind: v.kind, network: v.network, number: n, expiry: v.expiry.trim(), note: clean(r, v), points: d.points || [] };
      if (n && !/^\d{12,19}$/.test(n)) r.bad("number", "A card number is 12 to 19 digits."); else if (n && !M.luhn(n)) r.bad("number", "A digit is wrong: that number does not check.");
      if (data.expiry) { const m = /^(\d{2})\/?(\d{2})$/.exec(data.expiry); if (!m || +m[1] < 1 || +m[1] > 12) r.bad("expiry", "Write it as 08/29."); else data.expiry = m[1] + "/" + m[2]; }
      if (v.kind === "Credit") {
        data.limit = r.money("limit", { least: 0 }); data.closeDay = +v.closeDay || null; data.dueDay = +v.dueDay || null;
        const o = rec ? null : r.money("owed"); if (o !== null) data.points = M.withPoint(data.points, today(), o);
      }
      return r.done(data);
    },
    save: (data) => put("card", id, rec ? { ...data, points: standing(id, d).points || [] } : data, rec ? "Saved" : data.name + " added", at) });
}

/* ---- loans ---- */
export function loan(rec, again) {
  const d = rec ? rec.data : {}, id = rec ? rec.id : (again && again.id) || newId(), at = opened(rec, again), reducing = (v) => v.method === "reducing", bare = (v) => v.method === "owed", terms = (v) => !bare(v);
  const letter = (v) => reducing(v) || (bare(v) && d.method !== "owed");      /* one kept by its figures takes a new one from its own screen */
  form({ title: rec ? "Edit " + d.name : "Add a loan", draft: { form: "loan", id, edit: !!rec, on: at.rev, ask: again && again.ask }, values: again && again.values, ask: again && again.ask,
    fields: [
      { name: "name", label: "Name", type: "text", value: d.name, need: true, hint: "Home, car, personal" },
      { name: "lender", label: "Lender", type: "text", value: d.lender },
      { name: "method", label: "How interest is worked out", type: "pair", value: d.method || "reducing", options: [["reducing", "On what is owed"], ["flat", "Flat"], ["owed", "Not known"]] },
      { name: "principal", label: "Borrowed, MYR", type: "money", value: asMoney(d.principal), need: true },
      { name: "rate", label: "Rate, % p.a.", type: "rate", value: d.rate, need: true, hint: "Flat is how most car loans are quoted", when: terms },
      { name: "months", label: "Instalments in all", type: "number", value: d.months, need: true, hint: "35 years is 420", when: terms },
      { name: "instalment", label: "Instalment, MYR", type: "money", value: asMoney(d.instalment), hint: "Leave it empty if you do not know it" },
      { name: "dueDay", label: "Due on day", type: "select", value: d.dueDay || "", options: [["", "Not set"], ...days(31)], when: bare },
      { name: "first", label: "First instalment on", type: "date", value: d.first, need: true, when: terms },
      { name: "owed", label: "Owed by the lender's letter, MYR", type: "money", value: d.owedOn ? asMoney(d.owedOn.cents) : "", hint: "If you have a figure from them, the vault runs from it", when: letter },
      { name: "owedDay", label: "On", type: "date", value: d.owedOn ? d.owedOn.date : "", when: (v) => letter(v) && !!v.owed.trim() },
      { name: "security", label: "Secured on", type: "text", value: d.security, hint: "The home, the car" },
      note(d)],
    read(v) {
      const r = reader(v), data = { name: r.text("name", "Give it a name."), lender: r.text("lender"), method: v.method, principal: r.money("principal", { need: bare(v) ? "" : "What was borrowed?", least: 1 }), security: r.text("security"), note: clean(r, v) };
      const each = r.money("instalment", { least: 1 });
      if (terms(v)) Object.assign(data, { rate: r.rate("rate", "What is the rate?"), months: r.whole("months", 1, 600, "How many instalments?"), first: r.day("first", "Choose the day.") });
      const c = letter(v) && v.owed.trim() ? r.money("owed", { least: 0 }) : null, on = c === null ? null : r.day("owedDay", "On which day?");
      if (on && data.first && on < M.addMonths(data.first, -1)) r.bad("owedDay", "That is before the loan began."); else if (on > today()) r.bad("owedDay", "That day has not come.");
      if (bare(v)) return r.done({ ...data, instalment: each, dueDay: +v.dueDay || null, points: on ? M.withPoint(d.points, on, c) : d.points || [] });
      if (on) data.owedOn = { cents: c, date: on };
      if (Object.keys(r.errors).length) return r.done(data);
      data.instalment = each || M.instalmentOf(data);
      if (!M.schedule(data)) r.bad("instalment", "That is less than the interest, so the loan would never end.");
      else if (data.method === "flat" && data.instalment * data.months < data.principal) r.bad("instalment", "That does not pay back what was borrowed.");
      return r.done(data);
    },
    /* an open form keeps the figures given on another device meanwhile */
    save: (data) => put("loan", id, rec && data.method === "owed" && d.method === "owed" ? { ...data, points: standing(id, d).points || [] } : data, rec ? "Saved" : data.name + " added", at) });
}

/* ---- a statement's line (the statement's own form is statement.js) ---- */
export function line(s, i, again) {
  const l = i >= 0 ? s.data.lines[i] : null, isCard = (S.get(s.data.owner) || {}).kind === "card", rs = rules(), cat = l ? M.categoryOf(l, rs, isCard) : M.NONE, key = l ? M.merchant(l.text) : "";
  /* asked once more, as every other thing taken away here is */
  let sent = false;
  const out = h("div", { class: "vault-block" }), rest = () => { out.replaceChildren(pill("Take this line out", ask, "quiet danger")); return out; };
  const ask = () => { out.replaceChildren(notice("Take this line out?", " The statement as it is now can be brought back for 30 days, from Settings.", true, [pill("Keep it", () => rest().firstChild.focus(), "sm"),
    pill("Take it out", () => { out.replaceChildren(h("p", { class: "amb-empty", role: "status" }, "Taking it out")); rewrite((ls) => ls.filter((_, k) => k !== i), "Line taken out").catch((e) => { rest(); toast(e); }); }, "sm quiet")])); out.querySelector("button").focus(); };
  form({ title: l ? "Edit this line" : "Add a line", draft: { form: "line", id: s.id, i, on: s.rev, get sent() { return sent; } }, values: again && again.values,
    fields: [
      { name: "cat", label: "What it was for", type: "select", value: cat, options: [M.NONE, ...M.CATEGORIES].map((c) => [c, c]), hint: "Transfer is money between your own accounts, or a card being paid" },
      ...(l ? [{ name: "every", label: "Use it for", type: "pair", value: "one", options: [["one", "This line"], ["all", "Every line like it"]] }] : []),
      { name: "text", label: "Line", type: "text", value: l ? l.text : "", max: 200, need: true }, { name: "date", label: "Day", type: "date", value: l ? l.date : s.data.to, need: true },
      { name: "way", label: "Money", type: "pair", value: l && l.amount > 0 ? "in" : "out", options: [["out", isCard ? "Spent" : "Out"], ["in", isCard ? "Paid in" : "In"]] }, { name: "cents", label: "Amount", type: "money", value: l ? asMoney(Math.abs(l.amount)) : "", need: true }],
    extra: l ? rest() : null,
    read(v) {
      const r = reader(v), c = r.money("cents", { need: "Type the amount.", least: 1 }), on = r.day("date", "Choose the day.");
      if (on && (on < s.data.from || on > s.data.to)) r.bad("date", "This statement runs " + period(s.data) + ".");
      return r.done({ line: { date: on, text: r.text("text", "What was it?"), amount: v.way === "in" ? c : -c, ...(v.cat === M.NONE ? {} : { cat: v.cat }) }, all: v.every === "all" && v.cat !== M.NONE, cat: v.cat });
    },
    save(x) {
      sent = true;
      /* its own word is written on the line only where a rule or a guess would not have said the same */
      const same = !x.all && l && x.cat === cat && !l.cat, more = {};
      if (same || x.all) delete x.line.cat;
      if (x.all) Object.assign(more, rulesTo([{ has: key, cat: x.cat }, ...rs.filter((r) => r.has !== key)]));
      return rewrite((ls) => (i >= 0 ? ls.map((y, k) => (k === i ? x.line : x.all && M.merchant(y.text) === key ? { date: y.date, text: y.text, amount: y.amount } : y)) : ls.concat(x.line)).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), x.all ? "Every line like it is now " + x.cat : "Saved", more);
    } });
  async function rewrite(f, said, more = {}) {
    const now = S.get(s.id), mine = here();
    if (!now || now.rev !== s.rev) throw "This statement was changed a moment ago. Close this and open the line again.";
    await write({ puts: [{ id: s.id, kind: "statement", data: { ...now.data, lines: f(now.data.lines) }, on: now.rev }, ...(more.puts || [])], dels: more.dels, keeps: now.data.file ? [now.data.file.id] : [] });
    if (!S.isOpen()) return;
    shut(mine); toast(said); after("#/statements/" + s.id);
  }
}

/** The rules as they are to stand. Two devices may each have made the first of them: they are one list from the next change on. */
export function rulesTo(list) {
  const [first, ...others] = S.all("rules");
  return { puts: [{ id: first ? first.id : newId(), kind: "rules", data: { rules: list } }], dels: others.map((r) => r.id) };
}

/* ---- taking a record away ---- */
export function remove(rec) {
  const all = () => S.all("statement").filter((s) => s.data.owner === rec.id), own = all(), name = rec.kind === "statement" ? "this statement" : rec.data.name;
  const say = h("p", { class: "amb-field__error", role: "alert", hidden: true });
  sheet({ title: "Delete " + name + "?", body: [h("p", { class: "vault-note" }, (own.length ? "Its " + (own.length === 1 ? "statement goes" : own.length + " statements go") + " with it. " : "") + "It can be brought back for 30 days, from Settings."), say],
    foot: [pill("Delete it", async (e) => { const mine = here(); e.target.setAttribute("aria-disabled", "true"); try { const gone = [S.get(rec.id) || rec, ...all()]; await S.save({ dels: gone.map((r) => r.id), filesGone: gone.map((r) => r.data.file && r.data.file.id).filter(Boolean) }); if (!S.isOpen()) return; shut(mine); toast("Deleted"); after("#/" + PLACE[rec.kind]); } catch (x) { say.textContent = words(x); say.hidden = false; e.target.removeAttribute("aria-disabled"); } }, "danger block"), pill("Keep it", () => shut(), "quiet block")] });
}

/* ---- a file out of the vault ---- */
/** The phone lets a page hand over a file only straight from a tap, so the file is made ready first and handed over by a second one. It may
 *  come long after he asked: a sheet he has opened since is left as it is, typed in or not, and nothing opens over the lock. */
export function offer(name, type, bytes, says, more) {
  const d = $("sheet");
  if (!S.isOpen()) return;
  if (d.open && !d.querySelector("[data-ready]")) return toast("Your file came while this was open. Ask for it again");
  const f = new File([bytes], name, { type });
  sheet({ title: "Ready", body: [h("p", { class: "vault-note", "data-ready": "" }, says || name), more], foot: [pill("Save or share", async () => {
    try {
      if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f] });
      else { const a = h("a", { href: URL.createObjectURL(f), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      shut();
    } catch (e) { if (e.name !== "AbortError") toast("Could not hand it over"); }
  }, "block")] });
}
export async function openFile(f) {
  toast("Opening the seal");
  try { offer(f.name, f.type, await S.getFile(f.id), f.name + ". Once saved outside the vault it is no longer sealed."); } catch (e) { if (S.isOpen()) toast(words(e)); }
}

/** A form that the lock shut, opened again with what had been typed. Answers false where what it was about has gone. */
export function reopen(x) {
  const rec = S.get(x.id);
  if ((x.edit || ["point", "line"].includes(x.form)) && !rec) return false;
  if (x.form === "line") { if (x.on !== rec.rev && (x.i >= 0 || x.sent)) return false; line(rec, x.i, x); } else if (x.form === "statement") statement(x.edit ? rec : null, x);
  else ({ account, card, loan, point })[x.form](x.edit || x.form === "point" ? rec : null, x);
  return true;
}
export { ownerName, amount, statement };
