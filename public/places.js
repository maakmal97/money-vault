/* places.js: the five places. Each answers what its screen holds: {mood, title, kicker, list, record}. Nothing here seals, fetches
 * or keeps anything: it reads the open store and hands work to forms. */
import * as S from "./store.js?v=6e683a281572";
import * as M from "./model.js?v=6e683a281572";
import * as F from "./edit.js?v=6e683a281572";
import { waiting } from "./bring.js?v=6e683a281572";
import { h, icon, pill, row, list, quiet, section, lede, notice, basis, empty, plate, plateRow, secret, table, chart, meterRow, chip, sum, initials, masked, ending, amount } from "./dom.js?v=6e683a281572";

export const today = () => M.dayOf(new Date());
const byName = (a, b) => a.data.name.localeCompare(b.data.name);
const accounts = () => S.all("account").sort(byName), cards = () => S.all("card").sort(byName), loans = () => S.all("loan").sort(byName);
const statements = () => S.all("statement").sort((a, b) => (a.data.to < b.data.to ? 1 : a.data.to > b.data.to ? -1 : 0));
const rules = () => { const had = new Set(); return S.all("rules").flatMap((r) => r.data.rules).filter((r) => !had.has(r.has) && had.add(r.has)); };
const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
const add = (label, click) => pill(label, click);
export const ownerName = (id) => { const o = S.get(id); return o ? o.data.name : "An account that was deleted"; };
const period = (s) => M.showDay(s.from) + " to " + M.showDay(s.to);
const mood = { account: "lagoon", card: "flare", loan: "dusk", statement: "slate" };
const link = { account: "#/accounts/", card: "#/cards/", loan: "#/loans/", statement: "#/statements/" };

const tools = (edit, remove, more = []) => h("div", { class: "vault-acts" }, more, pill("Edit", edit, "quiet"), pill("Delete", remove, "quiet"));
const note = (t) => (t ? h("div", { class: "amb-pane" }, h("p", { class: "vault-note" }, t)) : null);

/* ---- accounts ---- */

export function accountsPlace(id) {
  const as = accounts(), cs = cards(), ls = loans(), st = statements(), day = today(), w = M.worth(as, cs, ls, st, day), due = M.dueSoon(cs, ls, st, day, 14);
  const none = w.missing.filter((x) => x.kind === "account").length;
  return {
    mood: "lagoon", title: "Accounts", kicker: as.length ? plural(as.length, "account") : "None yet",
    list: [
      as.length ? lede({ label: "You hold", figure: sum(w.has), line: [w.owes ? "Less " + amount(w.owes) + " owed: " + amount(w.net) + " in all." : null, none ? " " + plural(none, "account has", "accounts have") + " no figure yet." : null], acts: [add("Add an account", () => F.account())] })
        : [notice("Nothing is here yet.", "Add what you hold first: each bank account, deposit and wallet, with what is in it today."), pill("Add an account", () => F.account(), "block")],
      due.length ? [quiet("Due in the next 14 days"), list(due.map((x) => row({ href: link[x.kind] + x.id, mark: initials(x.name), mood: mood[x.kind], title: x.name, sub: M.showDay(x.date), trail: sum(x.cents), under: x.kind === "card" ? "Owed on the card" : "Instalment" })), "Due in the next 14 days")] : null,
      as.length ? [quiet("Accounts"), list(as.map((a) => {
        const p = M.latest(a, st), c = a.data.currency || "MYR";
        return row({ href: "#/accounts/" + a.id, mark: initials(a.data.name), mood: "lagoon", title: a.data.name, sub: [a.data.type, a.data.number ? masked(a.data.number) : null].filter(Boolean).join(", "), trail: p ? sum(p.cents, c) : "No figure", under: p ? (c === "MYR" ? M.showDay(p.date) : amount(M.toMYR(p.cents, a.data))) : null, current: a.id === id });
      }), "Accounts")] : null,
    ],
    record: id ? accountRecord(S.get(id)) : null,
  };
}
function figures(rec, code, label) {
  const pts = M.points(rec, statements()), last = pts.slice(-12);
  if (pts.length < 2) return null;
  return [section("Figures", plural(pts.length, "day")), last.length >= 3 ? pointsChart(last, label, code) : null,
    table({ heads: [{ head: "Day", day: true }, { head: "From" }, { head: "Figure, " + code, num: true }], rows: pts.slice(-24).reverse().map((p) => [M.showDay(p.date), p.from === "typed" ? "Typed" : "Statement", M.money(p.cents)]), long: true })];
}
function lineScale(values) {
  const hi = Math.max(0, ...values), lo = Math.min(0, ...values), s = M.scale(Math.max(hi, -lo), 4), top = Math.ceil(hi / s.step) * s.step, floor = Math.floor(lo / s.step) * s.step;
  return { scale: { top: top || (floor ? 0 : s.step), step: s.step }, floor };
}
const pointsChart = (pts, label, code) => chart({ what: label + ", " + code, line: true, short: pts.map((p) => +p.date.slice(8) + " " + M.shortMonth(p.date)), long: pts.map((p) => M.showDay(p.date)), head: "Day", series: [{ name: label, values: pts.map((p) => p.cents) }], ...lineScale(pts.map((p) => p.cents)), said: pts.length === 12 ? "The last twelve figures." : null });
const statementRows = (owner) => {
  const mine = statements().filter((s) => s.data.owner === owner.id);
  return [section("Statements", mine.length ? String(mine.length) : null), mine.length ? list(mine.map((s) => statementRow(s, null, true)), "Statements") : basis("None yet. A statement keeps this figure up to date and feeds the analysis."), pill("Add a statement", () => F.statement(null, { owner: owner.id }), "quiet")];
};
function accountRecord(a) {
  const d = a.data, code = d.currency || "MYR", p = M.latest(a, statements());
  return [h("h2", { class: "amb-section", id: "record", tabindex: "-1" }, d.name),
    lede({ label: "Balance", figure: p ? sum(p.cents, code) : "No figure", line: p ? [(p.from === "typed" ? "Typed" : "From the statement") + " for " + M.showDay(p.date) + ".", code !== "MYR" ? " " + amount(M.toMYR(p.cents, d)) + " at " + d.rate + "." : null] : "Give it the balance it has today.", acts: [pill("Update the balance", () => F.point(a))] }),
    plate([d.bank ? plateRow("Bank", d.bank) : null, plateRow("Kind", d.type), d.number ? secret("Account number", d.number) : null, code !== "MYR" ? plateRow("One " + code + " in MYR", d.rate, false) : null]),
    note(d.note), figures(a, code, "Balance"), statementRows(a), tools(() => F.account(a), () => F.remove(a))];
}

/* ---- cards ---- */

export function cardsPlace(id) {
  const cs = cards(), st = statements(), day = today(), now = cs.map((c) => M.cardNow(c, st, day)), owed = now.reduce((n, x, i) => n + (M.owing(cs[i]) ? x.owed || 0 : 0), 0);
  const credit = cs.map((c, i) => [c, now[i]]).filter(([c, n]) => c.data.kind === "Credit" && c.data.limit && n.owed !== null), limit = credit.reduce((n, [c]) => n + c.data.limit, 0), used = credit.reduce((n, [, x]) => n + Math.max(0, x.owed), 0);
  /* the share is of the cards that have a limit and a figure: where others are owed on too, the line says which it counts */
  const share = Math.round(used / limit * 100) + "% of " + amount(limit), all = cs.every((c, i) => !M.owing(c) || !now[i].owed || credit.some(([x]) => x === c)), unseen = cs.some((c, i) => c.data.kind === "Credit" && c.data.limit && now[i].owed === null);
  return {
    mood: "flare", title: "Cards", kicker: cs.length ? plural(cs.length, "card") : "None yet",
    list: [
      cs.length ? lede({ label: "Owed on cards", figure: sum(owed), line: !limit ? null : all ? share + " in limits is used." : "On the " + (credit.length === 1 ? "one card" : credit.length + " cards") + " with a limit" + (unseen ? " and a figure" : "") + ", " + share + " is used.", acts: [add("Add a card", () => F.card())] })
        : [notice("No cards yet.", "Add each card's number, expiry, limit and due day. The number stays hidden until you tap it. Never type a CVV or a PIN here."), pill("Add a card", () => F.card(), "block")],
      cs.length ? [quiet("Cards"), list(cs.map((c, i) => {
        const n = now[i], credit = c.data.kind === "Credit";
        return row({ long: true, href: "#/cards/" + c.id, mark: initials(c.data.name), mood: "flare", title: c.data.name, sub: [c.data.number ? masked(c.data.number) : null, M.runsOut(c.data.expiry, day) < 0 && c.data.expiry ? "expired" : null, n.used !== null ? Math.round(n.used * 100) + "% used" : null].filter(Boolean).join(", ") || (credit ? c.data.kind : c.data.issuer || null), trail: credit ? (n.owed !== null ? sum(n.owed) : "No figure") : "Debit", under: credit && n.due && n.owed > 0 ? "Due " + M.showDay(n.due) : null, current: c.id === id });
      }), "Cards")] : null,
    ],
    record: id ? cardRecord(S.get(id)) : null,
  };
}
function cardRecord(c) {
  const d = c.data, n = M.cardNow(c, statements(), today()), credit = d.kind === "Credit", face = h("div", { class: "amb-card__number" }, d.number ? masked(d.number) : "No number kept");
  const groups = (x) => String(x).replace(/(.{4})(?=.)/g, "$1 ");
  return [h("h2", { class: "amb-section", id: "record", tabindex: "-1" }, d.name),
    h("div", null, h("div", { class: "amb-card", "data-theme": "dark", "data-mood": "flare", role: "img", "aria-label": d.name + (d.number ? ", ending " + ending(d.number) : "") }, h("div", { class: "amb-card__issuer" }, h("span", null, d.issuer || d.name), icon("card")), face,
      h("div", { class: "amb-card__meta" }, d.expiry ? h("span", null, "Expires", h("strong", null, d.expiry)) : h("span"), h("span", { class: "amb-card__network" }, d.network)))),
    credit ? lede({ label: "Owed", figure: n.owed !== null ? sum(n.owed) : "No figure", line: [n.at ? "On " + M.showDay(n.at) + "." : "Give it what is owed today.", n.due && n.owed > 0 ? " Due " + M.showDay(n.due) + "." : null], acts: [pill("Update what is owed", () => F.point(c))] }) : null,
    credit && n.used !== null ? list([meterRow({ title: "Limit used", trail: Math.round(n.used * 100) + "%", sub: n.left >= 0 ? amount(n.left) + " left of " + amount(d.limit) : amount(-n.left) + " over " + amount(d.limit), max: d.limit, value: Math.min(d.limit, Math.max(0, n.owed)), label: Math.round(n.used * 100) + "% of the limit used" })], "Limit") : null,
    plate([d.number ? secret("Card number", d.number, (on) => { face.textContent = on ? groups(d.number) : masked(d.number); }) : null, plateRow("Kind", d.kind + (d.network && d.network !== "Other" ? ", " + d.network : "")), d.expiry ? plateRow("Expires", d.expiry, false) : null,
      credit && d.closeDay ? plateRow("Statement closes", "Day " + d.closeDay + ", next " + M.showDay(n.closes)) : null, credit && d.dueDay ? plateRow("Payment due", "Day " + d.dueDay + ", next " + M.showDay(n.due)) : null]),
    ((left) => (left === null || left > 45 ? null : left < 0 ? notice("This card has expired.", " Put the new one's number and expiry in its place with Edit.", true) : notice("It expires at the end of the month" + (left > 31 ? " after this one" : "") + ".", " Expect a new one from the bank.")))(M.runsOut(d.expiry, today())),
    note(d.note), credit ? [figures(c, "MYR", "Owed"), statementRows(c)] : null, tools(() => F.card(c), () => F.remove(c))];
}

/* ---- loans ---- */

export function loansPlace(id) {
  const ls = loans(), now = ls.map((l) => M.loanNow(l.data, today())), owed = now.reduce((n, x) => n + (x && x.owed ? x.owed : 0), 0), each = now.reduce((n, x) => n + (x && x.next ? x.next.interest + x.next.principal : 0), 0);
  return {
    mood: "dusk", title: "Loans", kicker: ls.length ? plural(ls.length, "loan") : "None yet",
    list: [
      ls.length ? lede({ label: "Owed on loans", figure: sum(owed), line: each ? "Next instalments come to " + amount(each) + "." : now.some((x) => x && x.owed > 0) ? "No instalment day is kept." : "Nothing more falls due.", acts: [add("Add a loan", () => F.loan())] })
        : [notice("No loans yet.", "Add a home, car or personal loan by its first terms. The vault works out what is left, the interest still to come and what settling early would save."), pill("Add a loan", () => F.loan(), "block")],
      ls.length ? [quiet("Loans"), list(ls.map((l, i) => {
        const n = now[i];
        if (n && M.byFigure(l)) return row({ href: "#/loans/" + l.id, mark: initials(l.data.name), mood: "dusk", title: l.data.name, sub: l.data.lender || "Its terms are not kept", trail: n.owed === null ? "No figure" : sum(n.owed), under: n.next ? "Next " + M.showDay(n.next.date) : n.at ? M.showDay(n.at) : null, current: l.id === id });
        return row({ href: "#/loans/" + l.id, mark: initials(l.data.name), mood: "dusk", title: l.data.name, sub: n && n.next ? plural(n.left, "instalment") + " left" : "Paid off", trail: n ? sum(n.owed) : "Check it", under: n && n.next ? "Next " + M.showDay(n.next.date) : null, current: l.id === id });
      }), "Loans")] : null,
    ],
    record: id ? loanRecord(S.get(id)) : null,
  };
}
function loanRecord(l) {
  const d = l.data, day = today(), n = M.loanNow(d, day), flat = d.method === "flat";
  const head = h("h2", { class: "amb-section", id: "record", tabindex: "-1" }, d.name);
  if (!n) return [head, notice("This does not work out.", "The instalment is smaller than the interest, so the loan would never end. Check its terms.", true), tools(() => F.loan(l), () => F.remove(l))];
  if (M.byFigure(l)) return [head,
    lede({ label: "Owed", figure: n.owed === null ? "No figure" : sum(n.owed), line: [n.at ? "On " + M.showDay(n.at) + "." : "Give it what is owed today.", n.next ? " Next " + amount(n.next.principal) + " on " + M.showDay(n.next.date) + "." : null], acts: [pill("Update what is owed", () => F.point(l))] }),
    plate([d.lender ? plateRow("Lender", d.lender) : null, d.principal ? plateRow("Borrowed", amount(d.principal), false) : null, d.instalment ? plateRow("Instalment", amount(d.instalment), false) : null, d.dueDay ? plateRow("Due", "Day " + d.dueDay + " of the month") : null, d.security ? plateRow("Secured on", d.security) : null]),
    basis("Its rate and instalments are not kept, so the vault shows only the figures you give it. Edit adds them."),
    note(d.note), figures(l, "MYR", "Owed"), tools(() => F.loan(l), () => F.remove(l))];
  return [head,
    lede({ label: "Owed today", figure: sum(n.owed), line: n.next ? ["Next " + amount(n.next.interest + n.next.principal) + " on " + M.showDay(n.next.date) + "."] : "Every instalment is past." }),
    list([meterRow({ title: plural(n.paid, "instalment") + " paid", sub: n.next ? plural(n.left, "instalment") + " left, the last on " + M.showDay(n.ends) : null, trail: Math.round(n.paid / n.count * 100) + "%", max: n.count, value: n.paid, label: n.paid + " of " + n.count + " instalments paid" })], "Paid so far"),
    plate([d.lender ? plateRow("Lender", d.lender) : null, plateRow("Borrowed", amount(d.principal), false), plateRow("Rate", d.rate + "% p.a., " + (flat ? "flat" : "reducing"), false), plateRow("Instalment", amount(d.instalment), false),
      plateRow("Interest paid so far", amount(n.interestPaid), false), plateRow("Interest still to come", amount(n.interestLeft), false), d.owedOn ? plateRow("The lender's figure", amount(d.owedOn.cents) + " on " + M.showDay(d.owedOn.date)) : null, d.security ? plateRow("Secured on", d.security) : null]),
    n.next ? [section("Settling early"), notice(amount(n.interestLeft) + " of interest would not fall due.", " " + (flat ? "By the rule of 78, which hire purchase uses: settle today and pay about " + amount(n.owed) + "." : "Settle today and pay about " + amount(n.owed) + ".") + " The lender's own letter and charges decide the final figure.")] : null,
    n.next && !flat ? extraPanel(d, day) : null,
    note(d.note),
    [section("Year by year"), table({ heads: [{ head: "Year" }, { head: "Paid", num: true }, { head: "Interest", num: true }, { head: "Owed at the end", num: true }], rows: M.yearly(n.rows).map((y) => [y.year, M.money(y.paid), M.money(y.interest), M.money(y.left)]), long: true }),
      basis("MYR. Worked out from the terms above, taking it that each instalment is paid on its day." + (d.owedOn ? " From " + M.showDay(d.owedOn.date) + " it runs from the lender's own figure." : ""))],
    tools(() => F.loan(l), () => F.remove(l))];
}
function extraPanel(d, day) {
  const out = h("p", { class: "amb-basis", role: "status" }, "Type a sum to see what it would save.");
  const input = h("input", { class: "amb-input amb-input--amount", type: "text", inputmode: "decimal", autocomplete: "off", input: () => {
    const c = M.parseMoney(input.value), x = c > 0 ? M.extra(d, day, c) : null;
    out.textContent = x ? "The loan ends " + (x.months ? plural(x.months, "month") + " sooner" : "in the same month") + " and costs " + amount(x.interest) + " less in interest." : "Type a sum to see what it would save.";
  } });
  return h("div", { class: "vault-block" }, section("Paying more each month"), h("label", { class: "amb-field" }, h("span", { class: "amb-field__label" }, "On top of the instalment, MYR"), input), out);
}

/* ---- statements ---- */

function statementRow(s, current, plain) {
  const o = S.get(s.data.owner), c = M.check(s.data, o && o.kind === "card"), code = (o && o.data.currency) || "MYR";
  const lines = s.data.lines.length;
  return row({ href: "#/statements/" + s.id, mark: plain ? null : initials(ownerName(s.data.owner)), mood: mood[o ? o.kind : "statement"], title: plain ? period(s.data) : ownerName(s.data.owner), sub: (plain ? "" : period(s.data) + ". ") + (lines ? plural(lines, "line") : "No lines"), trail: sum(s.data.closing, code), under: !lines ? "Closing" : c.off ? "Off by " + amount(Math.abs(c.off), code) : "Adds up", current: s.id === current });
}
export function statementsPlace(id) {
  const st = statements(), can = S.all("account").length + S.all("card").length, off = st.filter((s) => s.data.lines.length && M.check(s.data, (S.get(s.data.owner) || {}).kind === "card").off).length;
  return {
    mood: "slate", title: "Statements", kicker: st.length ? "Up to " + M.showDay(st[0].data.to) : "None yet",
    list: [
      id ? null : waiting(),
      st.length ? lede({ label: "Kept here", figure: plural(st.length, "statement"), line: off ? plural(off, "does", "do") + " not add up." : "Every one with lines adds up.", acts: [add("Add a statement", () => F.statement())] })
        : can ? [notice("No statements yet.", "Add one from your bank's PDF or CSV: it is read here, on this device, and sealed. Or type its lines."), pill("Add a statement", () => F.statement(), "block")]
          : notice("Add an account or a card first.", "A statement belongs to one of them."),
      st.some((s) => s.data.lines.length) ? finder(st) : null,
      st.length ? [quiet("Newest first"), list(st.map((s) => statementRow(s, id)), "Statements")] : null,
    ],
    record: id ? [waiting(), statementRecord(S.get(id))].flat() : null,
  };
}
/* a payment looked for by its words or its amount, over every statement at once */
function finder(st) {
  const box = h("div", { class: "vault-block" }), MOST = 40;
  const input = h("input", { class: "amb-input", type: "search", autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: "A name or an amount", input: () => {
    const got = M.find(st, input.value), code = (o) => (S.get(o) || { data: {} }).data.currency || "MYR";
    box.replaceChildren(...(input.value.trim().length < 2 ? [] : got.length ? [list(got.slice(0, MOST).map((l) => row({ href: link.statement + l.id, title: l.text, sub: M.showDay(l.date) + ", " + ownerName(l.owner), trail: [l.amount > 0 ? "+" : "\u2212", M.money(Math.abs(l.amount))], under: code(l.owner) === "MYR" ? null : code(l.owner), tone: l.amount > 0 ? "pos" : null })), "Lines found"),
      basis(got.length > MOST ? "The newest " + MOST + " of " + got.length + "." : plural(got.length, "line") + ".")] : [empty("No line holds that.")]));
  } });
  return h("div", { class: "vault-block" }, h("label", { class: "amb-field" }, h("span", { class: "amb-field__label" }, "Find a line"), input), box);
}
function statementRecord(s) {
  const d = s.data, o = S.get(d.owner), isCard = !!o && o.kind === "card", c = M.check(d, isCard), code = (o && o.data.currency) || "MYR", rs = rules(), dup = M.overlap(d, s.id, statements()), gap = dup ? null : M.broken(d, s.id, statements());
  const tone = !d.lines.length ? notice("No lines yet.", "Its closing figure counts. Add lines to see where the money went.") : c.off ? notice("Off by " + amount(Math.abs(c.off), code) + ".", " Its lines come to " + amount(c.want, code) + " and it says it closes at " + amount(d.closing, code) + ". A line is missing, doubled or has the wrong sign.", true) : null;
  return [h("h2", { class: "amb-section", id: "record", tabindex: "-1" }, ownerName(d.owner), " ", h("span", { class: "amb-section__note" }, period(d))),
    tone, dup ? notice("Two statements cover the same days.", "The other runs " + period(dup.data) + ". A line in both is counted twice.", true) : null,
    gap ? notice("It does not follow on from the one before.", " That one closes at " + amount(gap.data.closing, code) + " on " + M.showDay(gap.data.to) + " and this one opens at " + amount(d.opening, code) + ". One between them may be missing.") : null,
    plate([plateRow(isCard ? "Owed at the start" : "Opening", amount(d.opening, code), false), plateRow(isCard ? "Paid in and refunds" : "In", amount(c.inn, code), false), plateRow(isCard ? "Spent" : "Out", amount(c.out, code), false), plateRow(isCard ? "Owed at the end" : "Closing", amount(d.closing, code), false)]),
    d.file ? list([row({ click: () => F.openFile(d.file), mark: icon("doc"), mood: "slate", title: d.file.name, sub: "Sealed with this statement", trail: Math.max(1, Math.round(d.file.size / 1024)).toLocaleString("en-GB") + " KB" })], "File") : null,
    section("Lines", d.lines.length ? String(d.lines.length) : null),
    d.lines.length ? list(d.lines.map((l, i) => row({ click: () => F.line(s, i), title: l.text, sub: M.showDay(l.date) + ", " + M.categoryOf(l, rs, isCard), trail: (l.amount > 0 ? "+" : "\u2212") + M.money(Math.abs(l.amount)), tone: l.amount > 0 ? "pos" : null })), "Lines") : null,
    pill("Add a line", () => F.line(s, -1), "quiet"), note(d.note), tools(() => F.statement(s), () => F.remove(s))];
}

/* ---- analysis ---- */

export const view = { month: "" };
export function analysisPlace(id, redraw) {
  const as = accounts(), cs = cards(), ls = loans(), st = statements(), day = today(), w = M.worth(as, cs, ls, st, day), line = M.worthLine(as, cs, ls, st, day);
  const lines = M.allLines(st, new Map(as.concat(cs).map((x) => [x.id, x])), rules()), months = [...new Set(lines.map((l) => l.month))].sort();
  if (!months.includes(view.month)) view.month = months[months.length - 1] || "";
  const last = months.slice(-6), fl = M.flow(lines, last), sp = view.month ? M.spending(lines, view.month) : [], out = sp.reduce((n, x) => n + x.cents, 0), rec = M.recurring(lines), none = sp.find((x) => x.cat === M.NONE);
  if (!as.length && !cs.length && !ls.length) return { mood: "lagoon", title: "Analysis", kicker: "None yet", list: [notice("Nothing to add up yet.", "Add an account, a card or a loan and your net worth starts here.")], record: null };
  const moved = line.length > 1 ? line[line.length - 1].net - line[line.length - 2].net : null, step = fl.length ? M.scale(Math.max(...fl.flatMap((x) => [x.in, x.out]))) : null;
  return {
    mood: "lagoon", title: "Analysis", kicker: "On " + M.showDay(day),
    list: [lede({ label: "Net worth", figure: sum(w.net), line: ["Holds " + amount(w.has) + ", owes " + amount(w.owes) + ".", moved ? " " + (moved > 0 ? "Up " : "Down ") + amount(Math.abs(moved)) + " on last month's end." : null] }),
      w.missing.length ? notice("Not counted: " + w.missing.map((x) => x.data.name).join(", ") + ".", " Each needs a figure first.") : null,
      line.length > 1 ? chart({ what: "Net worth, MYR", note: "At each month's end, and today", line: true, short: line.map((x) => M.shortMonth(x.month)), long: line.map((x) => M.showMonth(x.month)), series: [{ name: "Net worth", values: line.map((x) => x.net) }], ...lineScale(line.map((x) => x.net)), said: "From the first month in which every account has a figure. Foreign money at today's typed rate." }) : null,
      !months.length ? notice("Statements bring the rest.", "Add one with lines to see what came in, what went out and where it went.") : [
        chart({ what: "In and out, MYR", note: "By month, transfers between your own left out", short: last.map(M.shortMonth), long: last.map(M.showMonth), series: [{ name: "In", values: fl.map((x) => x.in) }, { name: "Out", values: fl.map((x) => x.out) }], scale: step, said: "Only months with a statement are here. A month counts what its statements hold so far." }),
        quiet("Where it went"),
        h("label", { class: "amb-field" }, h("span", { class: "amb-field__label" }, "Month"), h("span", { class: "amb-select" }, h("select", { class: "amb-input", id: "month", change: (e) => { view.month = e.target.value; redraw("month"); } }, months.slice().reverse().map((m) => h("option", { value: m, selected: m === view.month }, M.showMonth(m)))), icon("chevron", "amb-icon--sm"))),
        sp.length ? list(sp.map((x) => meterRow({ title: x.cat, sub: Math.round(x.cents / out * 100) + "% of what went out", trail: sum(x.cents), max: sp[0].cents, value: x.cents, label: x.cat + ", " + amount(x.cents) })), "Where it went") : empty("Nothing went out that month."),
        none ? notice(null, amount(none.cents) + " is not sorted yet. Open a statement and tap a line to say what it was for.") : null,
        rec.length ? [quiet("What comes round"), list(rec.map((x) => row({ title: x.name, sub: x.cat + ", in " + plural(x.months, "month"), trail: sum(x.cents), under: "Last " + M.showDay(x.last.date) })), "What comes round"), basis("The same name in three months or more. " + amount(rec.reduce((n, x) => n + x.cents, 0)) + " a month at the last amounts.")] : null]],
    record: null,
  };
}
export { rules, statements, period, chip };
