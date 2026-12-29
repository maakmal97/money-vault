/* statement.js: the statement's form. A bank's CSV or PDF is read here, on the device; what was read is shown line by line and held
 * against the statement's own figures, and lines out of a PDF are saved only once he has said they are right. Whatever could not be
 * told (a year, a column, which way a line went, which of two accounts) is asked, never filled in. */
import * as S from "./store.js?v=be1ecb2d3b59";
import * as M from "./model.js?v=be1ecb2d3b59";
import * as CSV from "./csv.js?v=be1ecb2d3b59";
import { wordsOf } from "./pdf.js?v=be1ecb2d3b59";
import { layout, settle } from "./layout.js?v=be1ecb2d3b59";
import { newId } from "./crypto.js?v=be1ecb2d3b59";
import { h, icon, pill, toast, notice, basis, table, list, row, amount } from "./dom.js?v=be1ecb2d3b59";
import { form, reader, asMoney, here } from "./sheet.js?v=be1ecb2d3b59";
import { tell, words } from "./say.js?v=be1ecb2d3b59";
import { put, clean, standing, opened, note } from "./edit.js?v=be1ecb2d3b59";
import { today, statements, period } from "./places.js?v=be1ecb2d3b59";

const MAX_FILE = 19 * 1024 * 1024, KEPT = " It will be kept with the statement, sealed. ", BY_HAND = "Add the bank's CSV, or save it with its figures and type its lines after.";
const UNREAD = {
  blank: ["This PDF is a picture of a page.", KEPT + "There are no words in it to read. " + BY_HAND], damaged: ["This PDF could not be opened.", KEPT + "It may be damaged. " + BY_HAND],
  long: ["This PDF is over 80 pages.", KEPT + BY_HAND], offline: ["The reader could not be fetched.", " There is no connection. Choose the file again when there is."],
};
const isPdf = (f) => /pdf/.test(f.type) || /\.pdf$/i.test(f.name), isCsv = (f) => /\.csv$/i.test(f.name) || /csv|text\/plain/.test(f.type);
const shown = (c) => (c > 0 ? "+" : "\u2212") + M.money(Math.abs(c));
const pickOf = (label, options, value, change) => h("label", { class: "amb-field" }, h("span", { class: "amb-field__label" }, label), h("span", { class: "amb-select" },
  h("select", { class: "amb-input", change: (e) => change(e.target.value) }, options.map(([v, t]) => h("option", { value: v, selected: v === value }, t))), icon("chevron", "amb-icon--sm")));

export function statement(rec, from = {}) {
  const d = rec ? rec.data : {}, id = rec ? rec.id : from.id || newId(), at = opened(rec, from), owners = S.all("account").concat(S.all("card")).sort((a, b) => a.data.name.localeCompare(b.data.name));
  let file = null, api = null, turn = 0;
  const filled = {};      /* what the files put into the fields, so a later one may change it and his own typing never is */
  /* what was read: {table, shape, flip, turned, out: rows he changed, pdf: {parts, ...} of layout.js} */
  let got = null, now = null;
  const owner = () => S.get(api.vals.owner) || { data: {} }, isCard = () => owner().kind === "card", code = () => owner().data.currency || "MYR";
  const seen = h("div", { class: "vault-block" }), proof = h("div", { class: "vault-block" }), kept = h("p", { class: "amb-field__hint", role: "status" }, d.file ? "Kept with it: " + d.file.name : "");

  /* ---- what was read, as lines ---- */
  /* a card's own file mostly writes a purchase as a plus: where most lines are pluses, they are turned. A card's PDF always does */
  function flipped() {
    const r = CSV.lines(got.table, got.shape, false, isCard());
    if (!isCard() || r.marked || got.shape.amount < 0) return false;
    return !!got.pdf || r.lines.filter((l) => l.amount > 0).length > r.lines.length / 2;
  }
  function work() {
    now = null;
    if (!got || !got.table) return;
    const r = CSV.lines(got.table, got.shape, got.flip, isCard()), all = r.lines.map((l, i) => ({ ...l, at: r.from[i], amount: got.turned.has(r.from[i]) ? -l.amount : l.amount }));
    now = { ...r, all, lines: all.filter((l) => !got.out.has(l.at)), ask: new Set(all.filter((l) => got.unsure.has(l.at) && !got.out.has(l.at)).map((l) => l.at)) };
  }
  const linesNow = () => (now ? now.lines.map(({ at: _, ...l }) => l) : null);
  function use(table, shape, more = {}) {
    got = { ...(got || {}), table, shape, flip: false, byHand: false, turned: new Set(), out: new Set(), unsure: new Set(), sure: false, ...more };
    if (!got.byHand) got.flip = flipped();
    got.owner = api.vals.owner;
  }
  /* one of the accounts in a PDF; where there is more than one, the one whose number stands over it, or he says which */
  function part(n) {
    const p = got.pdf.parts[n];
    got.pdf.at = n;
    if (!p) { got.table = null; return; }
    use(p.table, p.shape, { unsure: new Set(p.unsure) });
    /* amounts with nothing to say which way they went: a card's are spending, as a card's page has it; an account's are told only where every
     * one going the same way makes its own closing figure */
    const fits = (flip) => settle(p, CSV.lines(p.table, p.shape, flip, isCard()).lines, isCard()).proved;
    if (got.unsure.size === p.table.length - 1) { if (isCard()) got.unsure.clear(); else for (const flip of [true, false]) if (fits(flip) && !fits(!flip)) { got.flip = flip; got.unsure.clear(); } }
  }
  const last4 = () => { const n = String(owner().data.number || "").replace(/\D/g, ""); return n.length >= 4 ? n.slice(-4) : ""; };
  function parts() {
    const ps = got.pdf.parts, k = last4(), hits = k ? ps.map((p, i) => (p.head.replace(/[^0-9]+/g, " ").split(" ").some((x) => x.endsWith(k)) ? i : -1)).filter((i) => i >= 0) : [];
    part(ps.length === 1 ? 0 : hits.length === 1 ? hits[0] : -1);
  }

  /* ---- the screen of it ---- */
  function changed() { got.sure = false; api.touched = true; work(); draw(); fill(); check(); }
  function draw() {
    const open = seen.querySelector(".amb-disclose"), wasOpen = open && open.open;
    if (!got) { seen.replaceChildren(); return; }
    const pdf = got.pdf, top = [];
    /* a file whose lines have no year: the year taken is always shown and can be changed, whether he gave it or the file did */
    if (pdf && pdf.bare) {
      const y = String(pdf.year || ""), years = Array.from({ length: 12 }, (_, i) => String(+today().slice(0, 4) - i));
      top.push(pdf.needYear && !y ? notice("The file does not say which year.", " No date in it is plainly the statement's own. Choose the year and the lines are read.", true) : null,
        pickOf("The year of its newest line", [...(y ? [] : [["", "Choose"]]), ...(y && !years.includes(y) ? [y] : []).concat(years).map((v) => [v, v])], y, (v) => { if (v) read(layout(pdf.pages, +v), pdf.pages); }));
    }
    if (pdf && pdf.parts.length > 1) top.push(pdf.at < 0 ? notice("This file holds " + pdf.parts.length + " accounts.", " Choose the one this statement is for. Add it again for the other.", true) : null,
      pickOf("Which of the accounts in it", [["-1", "Choose"], ...pdf.parts.map((p, i) => [String(i), (i + 1) + ": " + (p.table.length - 1) + " lines" + (p.opens.length ? ", opens at " + M.money(p.opens[p.opens.length - 1]) : "")])], String(pdf.at), (n) => { part(+n); changed(); }));
    if (pdf && !got.again && last4() && !pdf.digits.split(" ").some((x) => x.endsWith(last4()))) top.push(notice("The number of " + owner().data.name + " is not in this file.", " Is this the right account?", true));
    if (!now) { seen.replaceChildren(...top.filter(Boolean)); return; }
    const plus = now.lines.filter((l) => l.amount > 0).length, wide = Math.max(...got.table.slice(0, 40).map((r) => r.length)), heads = got.shape.head ? got.table[got.shape.head - 1] : [];
    const col = (key, label) => pickOf(label, [["-1", "None"], ...Array.from({ length: wide }, (_, i) => [String(i), heads[i] || "Column " + (i + 1)])], String(got.shape[key]), (v) => {
      got.shape = { ...got.shape, [key]: +v }; if (key === "amount" && +v >= 0) got.shape.out = got.shape.in = -1; if ((key === "out" || key === "in") && +v >= 0) got.shape.amount = -1;
      got.turned.clear(); got.unsure.clear(); if (!got.byHand) got.flip = flipped(); changed();
    });
    const none = got.pdf && got.shape.amount < 0 && got.shape.out < 0 && got.shape.in < 0;
    seen.replaceChildren(...[...top,
      now.lines.length ? notice(now.lines.length + (now.lines.length === 1 ? " line read." : " lines read."), " " + (got.again ? "They were read before the vault locked. " : "") + (now.skipped.length ? now.skipped.length + " rows held no day or no amount and were left out. " : "") + (pdf ? "Hold them against the PDF. Tap one that is wrong." : "Check the first ones, then the columns if they look wrong."))
        : notice("No lines could be read.", none ? " Its columns have no names. Say below which is which." : " Choose which column is which.", true),
      now.ask.size ? notice(now.ask.size + (now.ask.size === 1 ? " line does not say which way it went." : " lines do not say which way they went."), " Tap each and say whether it was money in or out.", true) : null,
      !now.all.length ? null : pdf ? list(now.all.map((l) => one(l)), "The lines read")
        : table({ caption: "The first lines", heads: [{ head: "Day", day: true }, { head: "Line" }, { head: "In or out, " + code(), num: true }], rows: now.lines.slice(0, 4).map((l) => [M.showDay(l.date), l.text, shown(l.amount)]) }),
      got.again ? null : h("details", { class: "amb-disclose amb-disclose--fold", open: !now.lines.length || wasOpen }, h("summary", { class: "amb-disclose__head" }, h("h3", { class: "amb-disclose__title" }, "Which column is which"), icon("chevron", "amb-icon--sm amb-disclose__mark")),
        h("div", { class: "amb-disclose__body" }, col("date", "Day"), col("text", "Line"), col("amount", "Amount, in one column"), col("out", "Money out"), col("in", "Money in"), col("mark", "CR or DR"), col("balance", "Running balance"),
          h("label", { class: "amb-setting" }, h("span", { class: "amb-setting__name" }, now.marked ? "Amounts with no mark are money in" : "A plus is money out"), h("input", { class: "amb-switch", type: "checkbox", role: "switch", checked: got.flip, change: (e) => { got.flip = e.target.checked; got.byHand = true; got.unsure.clear(); changed(); } })))),
      pdf && pdf.left.length ? h("details", { class: "amb-disclose amb-disclose--fold" }, h("summary", { class: "amb-disclose__head" }, h("h3", { class: "amb-disclose__title" }, "Figures left out"), icon("chevron", "amb-icon--sm amb-disclose__mark")),
        h("div", { class: "amb-disclose__body" }, basis("Rows of the PDF that hold a figure and were not read as a line. If one is a line, add it after saving."), pdf.left.map((t) => h("p", { class: "vault-note" }, t)))) : null,
      now.lines.length ? basis(plus + " in, " + (now.lines.length - plus) + " out. " + (isCard() ? "On a card, a purchase is out and a payment is in." : "")) : null].filter(Boolean));
  }
  /* a line of a PDF: a tap opens what can be put right about it */
  function one(l) {
    const gone = got.out.has(l.at), ask = now.ask.has(l.at);
    if (got.tap !== l.at) return row({ click: () => { got.tap = l.at; draw(); const b = seen.querySelector("[data-first]"); if (b) b.focus({ preventScroll: true }); }, title: l.text, sub: M.showDay(l.date) + (gone ? ", left out" : ""), trail: gone ? "Left out" : ask ? "In or out?" : shown(l.amount), under: ask ? M.money(Math.abs(l.amount)) : null, tone: !gone && !ask && l.amount > 0 ? "pos" : null });
    const say = (more) => { more(); got.tap = null; changed(); }, way = (isIn) => () => say(() => { if ((l.amount > 0) !== isIn) { if (got.turned.has(l.at)) got.turned.delete(l.at); else got.turned.add(l.at); } got.unsure.delete(l.at); got.out.delete(l.at); });
    return h("li", { class: "vault-block" }, h("p", { class: "vault-note" }, M.showDay(l.date) + ". " + l.text + ", " + amount(Math.abs(l.amount), code())),
      h("div", { class: "vault-acts" }, pill(isCard() ? "Paid in" : "Money in", way(true), "sm" + (!ask && !gone && l.amount > 0 ? "" : " quiet"), { "data-first": "" }), pill(isCard() ? "Spent" : "Money out", way(false), "sm" + (!ask && !gone && l.amount < 0 ? "" : " quiet")),
        gone ? null : pill("Leave it out", () => say(() => got.out.add(l.at)), "sm quiet"), pill("Close", () => { got.tap = null; draw(); }, "sm quiet")));
  }
  /* the lines against the figures in the fields, said before anything is saved */
  function check() {
    const v = api.vals, ls = linesNow() || standing(id, d).lines || [], o = M.parseMoney(v.opening), c = M.parseMoney(v.closing), out = [];
    if (now && now.lines.length) {
      if (o === null || c === null) out.push(notice("Type its opening and closing figures.", " The lines are then held against them."));
      else {
        const k = M.check({ opening: o, closing: c, lines: ls }, isCard()), b = !now.ask.size && now.breaks > 0 && !got.out.size && !got.turned.size ? now.all[now.breaks] : null;
        if (!now.ask.size) out.push(k.off ? notice("Off by " + amount(Math.abs(k.off), code()) + ".", " The lines come to " + amount(k.want, code()) + " and the closing figure is " + amount(c, code()) + ". A line is missing, doubled or the wrong way round." + (b ? " The statement's own balance first differs at " + b.text.slice(0, 40) + ", " + M.showDay(b.date) + ": look just before it." : ""), true)
          : notice("It adds up.", " " + amount(o, code()) + (isCard() ? ", less " + amount(k.inn, code()) + " paid in, plus " + amount(k.out, code()) + " spent" : ", plus " + amount(k.inn, code()) + " in, less " + amount(k.out, code()) + " out") + ", makes " + amount(c, code()) + "."));
      }
    }
    if (v.to > today()) out.push(notice("It ends on a day that has not come.", " Is the year right? Until then its closing figure is not in your net worth.", true));
    if (v.from && v.to && v.owner && v.from <= v.to) { const dup = M.overlap({ owner: v.owner, from: v.from, to: v.to }, id, statements()); if (dup) out.push(notice("Another statement covers some of these days.", " It runs " + period(dup.data) + ". A line in both is counted twice.", true)); }
    if (got && got.pdf && now && now.lines.length) out.push(h("label", { class: "amb-setting" }, h("span", { class: "amb-setting__name" }, "I have held these against the PDF"), h("input", { class: "amb-switch", type: "checkbox", role: "switch", checked: got.sure, change: (e) => { got.sure = e.target.checked; } })));
    proof.replaceChildren(...out);
  }
  /* the days and balances the file gives, put into fields that are empty, or that this file filled before */
  function fill() {
    if (!now || !now.all.length || got.again) return;
    const v = api.vals, ls = now.all, pdf = got.pdf, set = (n, x) => { if (x !== null && x !== undefined && (!v[n].trim() || filled[n] === v[n])) { api.set(n, x); filled[n] = x; } };
    const first = ls.reduce((a, l) => (l.date < a ? l.date : a), ls[0].date), end = ls.reduce((a, l) => (l.date > a ? l.date : a), ls[0].date);
    set("from", pdf && pdf.from && pdf.from < first ? pdf.from : first); set("to", pdf && pdf.to && pdf.to > end ? pdf.to : end);
    const told = pdf ? settle(pdf.parts[pdf.at], now.lines, isCard()) : null, by = told && (told.proved || now.opening === null) ? told : now;
    set("opening", by.opening === null ? null : asMoney(by.opening)); set("closing", by.closing === null ? null : asMoney(by.closing));
  }

  /* ---- files ---- */
  function read(what, pages) { got = { pdf: { ...what, pages } }; parts(); changed(); }
  async function pdfOf(bytes, password, held) {
    const mine = ++turn, still = () => mine === turn && seen.isConnected;
    got = now = null;      /* another file's lines are never saved with this one */
    seen.replaceChildren(h("p", { class: "amb-empty", role: "status" }, "Reading the PDF")); proof.replaceChildren();
    await new Promise((r) => setTimeout(r, 30));      /* the words above are drawn first: the reading holds the page */
    try {
      const { pages } = await wordsOf(bytes, password), what = layout(pages);
      if (!still()) return;
      if (password && from.given) from.given.opened(password);
      if (!what.parts.length) { seen.replaceChildren(notice("No lines were found in this PDF.", KEPT + BY_HAND, true)); return; }
      read(what, pages);
    } catch (e) {
      if (!still()) return;
      if (e.why === "password" || e.why === "wrong") return locked(bytes, e.why === "wrong" && !held);
      seen.replaceChildren(notice(...(UNREAD[e.why] || UNREAD.damaged), true));
    }
  }
  /* the bank's own password on the file: used once, here, and not kept */
  function locked(bytes, wrong) {
    const err = h("span", { class: "amb-field__error", role: "alert", hidden: !wrong }, "That password does not open it."), go = () => { if (input.value) pdfOf(bytes, input.value); };
    const input = h("input", { class: "amb-input", type: "password", autocomplete: "off", autocapitalize: "none", spellcheck: "false", keydown: (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } } });
    seen.replaceChildren(notice("This PDF has a password.", " Banks often set one and say in their email how it is made up. " + (from.given ? "It is tried on the pack's other PDFs too, and let go of when the vault locks." : "It is used here, once, and not kept.") + " The file is kept as it came, password and all."),
      h("label", { class: "amb-field" + (wrong ? " is-error" : "") }, h("span", { class: "amb-field__label" }, "The PDF's password"), input, err), pill("Open the PDF", go, "block quiet"));
    input.focus({ preventScroll: true });
  }
  async function take(files) {
    const csvs = files.filter(isCsv), docs = files.filter((f) => !isCsv(f));
    if (csvs.length > 1 || docs.length > 1) { toast(csvs.length > 1 ? "One CSV to a statement" : "One PDF or picture to a statement"); return; }
    for (const f of docs) {
      if (!isPdf(f) && !/image\//.test(f.type)) { toast("A PDF, a CSV or a picture"); continue; }
      if (f.size > MAX_FILE) { toast("That file is over 19 MB"); continue; }
      file = { name: f.name.slice(0, 120), type: f.type || "application/pdf", size: f.size, bytes: new Uint8Array(await f.arrayBuffer()) };
      api.touched = true; kept.textContent = file.name + " will be sealed and kept with it.";
      /* with the bank's CSV beside it the PDF is only kept: the CSV is the surer of the two */
      if (isPdf(f) && !csvs.length && !(got && !got.pdf && got.table && !got.again)) await pdfOf(file.bytes, from.given && from.given.pass, true);
    }
    for (const f of csvs) {
      const t = CSV.rows(await f.text());
      if (!t.length) { toast("That file is empty"); continue; }
      turn++; got = null;
      use(t, CSV.guess(t)); changed();
    }
  }
  const input = h("input", { class: "amb-vh", type: "file", accept: ".pdf,application/pdf,.csv,text/csv,image/*", multiple: true, "aria-label": "Add the bank's files", change: () => { const fs = [...input.files]; input.value = ""; take(fs); } });
  const drop = h("label", { class: "amb-drop" }, icon("upload"), h("span", { class: "amb-drop__title" }, "Add the bank's PDF or CSV"), h("span", { class: "amb-drop__hint" }, "Read here, on this device, then sealed. A CSV is the surer of the two."), input);
  const again = rec && d.file && isPdf(d.file) ? pill("Read the PDF kept with it", async () => {
    const was = turn, had = file;
    try {
      toast("Opening the seal"); const bytes = await S.getFile(d.file.id);
      if (was !== turn || had !== file) return;      /* he has chosen another meanwhile: the one chosen last stands */
      file = null; kept.textContent = "Kept with it: " + d.file.name;      /* its lines go with it, and not with one chosen before */
      await pdfOf(bytes);
    } catch (e) { if (S.isOpen()) toast(words(e)); }
  }, "quiet block") : null;

  api = form({ title: rec ? "Edit this statement" : "Add a statement", values: from.values, lead: [drop, kept, again, seen].filter(Boolean), extra: proof,
    ask: from.ask, draft: { form: "statement", id, edit: !!rec, on: at.rev, ask: from.ask, get lines() { return linesNow() || from.lines || null; }, get read() { return got ? { pdf: !!got.pdf, ask: now ? now.lines.map((l, i) => (now.ask.has(l.at) ? i : -1)).filter((i) => i >= 0) : [] } : null; }, get file() { return file ? file.name : from.file || null; } },
    fields: [
      { name: "owner", label: "Of", type: "select", value: d.owner || from.owner, options: owners.map((o) => [o.id, o.data.name]) },
      { name: "from", label: "From", type: "date", value: d.from, need: true }, { name: "to", label: "To", type: "date", value: d.to, need: true },
      { name: "opening", label: "Opening balance", type: "money", value: asMoney(d.opening), need: true, hint: "On a card, what was owed at the start" },
      { name: "closing", label: "Closing balance", type: "money", value: asMoney(d.closing), need: true, hint: "On a card, what is owed at the end" }, note(d)],
    onInput: () => {
      if (!api) return;
      if (got && got.owner !== api.vals.owner) {
        got.owner = api.vals.owner;
        if (got.pdf && got.pdf.parts.length > 1) parts(); else if (got.table && !got.byHand) got.flip = flipped();
        got.owner = api.vals.owner; changed();
      } else check();
    },
    read(v) {
      const r = reader(v), was = standing(id, d), data = { owner: v.owner, from: r.day("from", "Choose the day."), to: r.day("to", "Choose the day."), opening: r.money("opening", { need: "Type the opening figure." }), closing: r.money("closing", { need: "Type the closing figure." }), note: clean(r, v), lines: linesNow() || was.lines || [], file: was.file || null };
      /* a line read a second time keeps the word he gave it */
      if (now && was.lines) { const had = new Map(was.lines.filter((l) => l.cat).map((l) => [l.date + l.amount + l.text, l.cat])); data.lines = data.lines.map((l) => (had.has(l.date + l.amount + l.text) ? { ...l, cat: had.get(l.date + l.amount + l.text) } : l)); }
      if (data.from && data.to && data.from > data.to) r.bad("to", "This is before it starts.");
      else if (data.from && data.to && data.lines.some((l) => l.date < data.from || l.date > data.to)) r.bad("to", "Some lines are on days outside these.");
      if (now && now.ask.size) r.bad("lines", "Some lines do not say which way they went. Tap each of them first.");
      else if (now && now.lines.length && got.pdf && !got.sure) r.bad("lines", "Hold the lines against the PDF first, then turn on the switch above.");
      return r.done(data);
    },
    async save(data) {
      const more = data.file ? { keeps: [data.file.id] } : {}, mine = here(), f = file;      /* taken before the file goes up, which may be long */
      if (f) {
        const fid = await tell(S.putFile(f.bytes));
        more.files = [fid]; if (data.file) { more.filesGone = more.keeps; delete more.keeps; }
        data.file = { id: fid, name: f.name, type: f.type, size: f.size };
      }
      await put("statement", id, data, rec ? "Saved" : "Statement added", at, more, mine);
    } });
  /* what the lock found half done: the lines as they were, to be looked at again; a file must be chosen again */
  if (from.lines && from.read) {
    use([["Day", "Line", "Amount"], ...from.lines.map((l) => [l.date, l.text, (l.amount < 0 ? "-" : "") + M.money(Math.abs(l.amount))])], { head: 1, date: 0, text: 1, amount: 2, out: -1, in: -1, balance: -1, mark: -1, monthFirst: false },
      { byHand: true, again: true, unsure: new Set((from.read.ask || []).map((i) => i + 1)), pdf: from.read.pdf ? { parts: [], at: 0, left: [] } : null });
    changed();
  }
  if (from.file) { kept.replaceChildren(notice("Choose " + from.file + " again.", " The vault let go of it as it locked.", true)); }
  if (from.lines || from.file) api.touched = true;
  check();
  if (from.given) take([from.given.file]);
}
