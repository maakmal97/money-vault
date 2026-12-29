/* sheet.js: the one sheet, and the forms that stand in it. A form that has been typed in is never lost to a stray tap: shutting it
 * asks first, and the vault locking keeps it, sealed, for after the unlock (app.js asks for draft()). */
import { h, $, icon, pill, notice } from "./dom.js?v=6e683a281572";
import { parseMoney, money, isDay } from "./model.js?v=6e683a281572";

let now = null;   /* {dirty(), values(), draft, done} of what is open */

export function sheet({ title, body, foot, dirty, values, draft, onClose }) {
  const d = $("sheet");
  if (d.open) { now = null; d.close(); }
  const head = h("div", { class: "amb-sheet__head" }, h("h2", { class: "amb-sheet__title", id: "sheet-title", tabindex: "-1" }, title),
    h("button", { type: "button", class: "amb-circle", "aria-label": "Close", click: () => tryClose() }, icon("close")));
  d.replaceChildren(head, h("div", { class: "amb-sheet__body" }, body), ...(foot ? [h("div", { class: "amb-sheet__foot" }, foot)] : []));
  d.dataset.mood = $("shell").dataset.mood;      /* it stands outside the shell, so it is given the shell's mood */
  now = { dirty: dirty || (() => false), values, draft, onClose };
  d.showModal();
  d.scrollTop = 0;
  $("sheet-title").focus({ preventScroll: true });
  return d;
}
/** What stands now, kept by whoever waits for an answer: `shut(mine)` then shuts that one, and never one he has opened since. */
export const here = () => now;
export function shut(mine = now) { const d = $("sheet"); if (d.open && mine === now) { now && (now.dirty = () => false); d.close(); } }
/** While a way in is being changed the sheet stays: shutting it then would leave him not knowing which paper to keep. */
export const busy = (on) => { if (now) now.busy = on; };
export const draft = () => (now && now.draft && now.dirty() ? { ...now.draft, values: now.values() } : null);
function tryClose() {
  const d = $("sheet");
  if (now && now.busy) return;
  if (!now || !now.dirty()) return d.close();
  if ($("unsaved")) return $("unsaved").scrollIntoView({ block: "nearest" });
  const n = notice("Not saved yet.", "Close it and what you typed is gone.", true, [pill("Keep editing", () => n.remove(), "sm"), pill("Throw it away", () => shut(), "sm quiet")]);
  n.id = "unsaved";
  d.querySelector(".amb-sheet__body").prepend(n);
  n.scrollIntoView({ block: "nearest" });
  n.querySelector("button").focus({ preventScroll: true });
}
export function wireSheet() {
  const d = $("sheet");
  d.addEventListener("cancel", (e) => { if (now && (now.busy || now.dirty())) { e.preventDefault(); tryClose(); } });
  /* a tap on the scrim reaches the dialog itself; Ambient would shut it from the document, so a form that is typed in answers first */
  d.addEventListener("click", (e) => {
    if (e.target !== d || !now || !(now.busy || now.dirty())) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { e.stopPropagation(); tryClose(); }
  });
  d.addEventListener("close", () => { if (d.open) return; const was = now; now = null; d.replaceChildren(); if (was && was.onClose) was.onClose(); });
}

/* ---- a form ----
 * fields: [{name, label, type: text|money|date|select|pair|note|number|digits|rate, value, options, hint, need, when(values), max}]
 * `lead` is what stands under the first field, `extra` under the last.
 * read(values) answers {errors: {name: words}} or {data}; save(data, values) does the work and may throw words to show. */
let uid = 0;
export function form({ title, ask = [], fields, action = "Save", read, save, draft: id, values: given, lead, extra, onInput }) {
  ask = ask || [];      /* choices nobody has made yet: they stand empty and are asked for, where a form would take the first */
  const asked = (x) => ask.includes(x.name) && !(given && given[x.name]), CHOOSE = ["", "Choose"];
  const start = Object.fromEntries(fields.map((f) => [f.name, f.value === undefined || f.value === null ? "" : String(f.value)]));
  const vals = { ...start, ...(given || {}) }, boxes = new Map();
  const say = h("p", { class: "amb-field__error", role: "alert", hidden: true });
  const f = h("form", { class: "vault-form", novalidate: true, autocomplete: "off", submit: (e) => { e.preventDefault(); go(); } });
  let api = null;
  const show = () => { for (const x of fields) if (x.when) boxes.get(x.name).box.hidden = !x.when(vals); if (onInput) onInput(vals, api); };
  const put = (name, v) => { vals[name] = v; clear(name); show(); };
  const clear = (name) => { const b = boxes.get(name); if (!b) return; b.box.classList.remove("is-error"); b.err.hidden = true; b.err.textContent = ""; if (b.input) b.input.removeAttribute("aria-invalid"); };
  for (const x of fields) {
    const key = "f" + (++uid), err = h("span", { class: "amb-field__error", id: key + "e", hidden: true }), hint = x.hint ? h("span", { class: "amb-field__hint", id: key + "h" }, x.hint) : null;
    const common = { id: key, name: x.name, "aria-describedby": (hint ? key + "h " : "") + key + "e", "aria-required": x.need ? "true" : null };
    let input, body;
    if (asked(x) && x.type === "select") x.options = [CHOOSE, ...x.options.filter(([v]) => v)];
    if (asked(x)) vals[x.name] = start[x.name] = "";
    if (x.type === "select") {
      input = h("select", { class: "amb-input", ...common, change: () => put(x.name, input.value) }, x.options.map(([v, t]) => h("option", { value: v, selected: v === vals[x.name] }, t)));
      if (!x.options.some(([v]) => v === vals[x.name])) vals[x.name] = start[x.name] = x.options[0][0];
      body = h("span", { class: "amb-select" }, input, icon("chevron", "amb-icon--sm"));
    } else if (x.type === "pair") {
      if (!asked(x) && !x.options.some(([v]) => v === vals[x.name])) vals[x.name] = start[x.name] = x.options[0][0];
      body = h("div", { class: "amb-segment", role: "group", "aria-label": x.label, "amb:change": (e) => put(x.name, e.detail.value) },
        x.options.map(([v, t]) => h("button", { type: "button", class: "amb-segment__opt", value: v, "aria-pressed": String(v === vals[x.name]), "aria-describedby": common["aria-describedby"] }, t)));
    } else {
      const kinds = { money: { type: "text", inputmode: "decimal" }, date: { type: "date", min: "1950-01-01", max: "2199-12-31" }, number: { type: "text", inputmode: "numeric" }, rate: { type: "text", inputmode: "decimal" },
        digits: { type: "text", inputmode: "numeric", autocomplete: "off" }, secret: { type: "password" }, words: { type: "text", autocapitalize: "none", spellcheck: "false" } };
      input = h(x.type === "note" ? "textarea" : "input", { class: "amb-input", type: x.type === "note" ? null : "text", rows: x.type === "note" ? 3 : null, autocomplete: "off", maxlength: x.max || (x.type === "note" ? 2000 : 80), ...kinds[x.type], ...common,
        value: vals[x.name], input: () => put(x.name, input.value) });
      body = input;
    }
    const box = h(x.type === "pair" ? "div" : "label", { class: "amb-field", for: x.type === "pair" ? null : key }, h("span", { class: "amb-field__label" }, x.label), body, hint, err);
    boxes.set(x.name, { box, err, input });
    f.append(box);
    if (lead && x === fields[0]) f.append(...[].concat(lead));
  }
  if (extra) f.append(...[].concat(extra));
  const button = h("button", { type: "submit", class: "amb-pill amb-pill--accent amb-pill--block" }, action);
  const go = async () => {
    if (button.getAttribute("aria-disabled") === "true") return;
    say.hidden = true;
    const r = read(vals), open = fields.filter((x) => ask.includes(x.name) && !vals[x.name] && !boxes.get(x.name).box.hidden);
    if (open.length) r.errors = { ...(r.errors || {}), ...Object.fromEntries(open.map((x) => [x.name, "Choose one."])) };
    for (const name of boxes.keys()) clear(name);
    if (r.errors) {
      let first = null;
      for (const [name, words] of Object.entries(r.errors)) { const b = boxes.get(name); if (!b) { say.textContent = words; say.hidden = false; continue; } b.box.classList.add("is-error"); b.err.textContent = words; b.err.hidden = false; if (b.input) b.input.setAttribute("aria-invalid", "true"); first = first || b; }
      if (first) (first.input || first.box.querySelector("button")).focus();
      /* a choice of buttons has no box to be called wrong: its question is brought into view with it, and said with the words */
      if (first && !first.input) { first.box.scrollIntoView({ block: "nearest" }); self.Ambient.say(first.box.firstChild.textContent + ": " + first.err.textContent); }
      return;
    }
    button.setAttribute("aria-disabled", "true"); button.textContent = "Saving";
    try { await save(r.data, vals); } catch (e) { say.textContent = typeof e === "string" ? e : e.words || "It could not be saved. Try again."; say.hidden = false; say.scrollIntoView({ block: "nearest" }); }
    button.removeAttribute("aria-disabled"); button.textContent = action;
  };
  api = { set: (name, v) => { vals[name] = v; const b = boxes.get(name); if (b.input) b.input.value = v; clear(name); }, form: f, vals };
  f.append(say, button);
  sheet({ title, body: f, draft: id, values: () => ({ ...vals }), dirty: () => fields.some((x) => vals[x.name] !== start[x.name]) || ((lead || extra) && api.touched) });
  show();
  return api;
}

/* ---- what the fields say when they are wrong ---- */
export const asMoney = (cents) => (cents === null || cents === undefined ? "" : money(cents).replace("\u2212", "-"));
export function reader(v) {
  const errors = {}, bad = (name, words) => { errors[name] = errors[name] || words; return null; };
  return {
    errors, done: (data) => (Object.keys(errors).length ? { errors } : { data }),
    text: (n, need) => { const s = v[n].trim(); return s || (need ? bad(n, need) : ""); },
    money: (n, { need, least = -Infinity } = {}) => { if (!v[n].trim()) return need ? bad(n, need) : null; const c = parseMoney(v[n]); return c === null ? bad(n, "Write it as 1,234.50.") : c < least ? bad(n, least === 0 ? "This cannot be less than nothing." : "This must be more than nothing.") : c; },
    day: (n, need) => (!v[n] ? (need ? bad(n, need) : "") : isDay(v[n]) ? v[n] : bad(n, "Choose a real date.")),
    whole: (n, lo, hi, need) => { const s = v[n].trim(); if (!s) return need ? bad(n, need) : null; return /^\d+$/.test(s) && +s >= lo && +s <= hi ? +s : bad(n, "A whole number from " + lo + " to " + hi + "."); },
    rate: (n, need) => { const s = v[n].trim().replace(/%$/, ""); if (!s) return need ? bad(n, need) : ""; return /^\d{1,3}(\.\d{1,6})?$/.test(s) ? s : bad(n, "Write it as 4.25."); },
    bad,
  };
}
