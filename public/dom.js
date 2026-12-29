/* dom.js: the page is built of nodes, never of markup in a string, so nothing he types or a bank writes can become an element.
 * (The policy refuses it too: Trusted Types are required and none is allowed.) Every part here is Ambient's, by its own classes. */
import { money, amount } from "./model.js?v=be1ecb2d3b59";

const SVG = "http://www.w3.org/2000/svg", DRAWN = new Set(["svg", "use", "g", "rect", "polyline"]);
export function h(tag, attrs, ...kids) {
  const el = DRAWN.has(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k, v);
    else if (k === "value" && tag !== "button" && tag !== "option" && tag !== "progress") el.value = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
export const icon = (name, cls = "") => h("svg", { class: "amb-icon" + (cls ? " " + cls : ""), "aria-hidden": "true" }, h("use", { href: "#amb-" + name }));
export const $ = (id) => document.getElementById(id);
export const toast = (text) => self.Ambient.toast(text);

export const pill = (label, click, cls = "", more = {}) => h("button", { type: "button", class: "amb-pill" + (cls ? " " + cls.split(" ").map((c) => "amb-pill--" + c).join(" ") : ""), click, ...more }, label);
export const circle = (name, label, click, more = {}) => h("button", { type: "button", class: "amb-circle", "aria-label": label, click, ...more }, icon(name));
export const initials = (name) => (String(name).toUpperCase().match(/[A-Z0-9]+/g) || ["?"]).slice(0, 2).map((w) => w[0]).join("");
export const thumb = (what, mood) => h("span", { class: "amb-thumb", "data-mood": mood, "aria-hidden": "true" }, what);
export const chip = (word, tone) => h("span", { class: "amb-chip" + (tone ? " amb-chip--" + tone : "") }, word);
/** An amount with its code first and small, the code never read apart from the figure. */
export const sum = (cents, code = "MYR") => [cents < 0 ? "\u2212" : "", h("span", { class: "amb-unit" }, code), " " + money(Math.abs(cents))];

/** A row on a card: to a record (href) or an act (click), or neither. */
export function row({ href, click, mark, mood, title, sub, trail, under, tone, current, label, long }) {
  const act = href || click;
  const inside = [mark ? thumb(mark, mood) : null,
    h("span", { class: "amb-row__text" }, h("span", { class: "amb-row__title" }, title), sub ? h("span", { class: "amb-row__sub" }, sub) : null),
    trail || act ? h("span", { class: "amb-row__trail" },
      trail ? h("span", { class: "amb-row__trail amb-row__trail--stack" }, h("span", { class: "amb-row__amount" + (tone ? " amb-" + tone : "") }, trail), under ? h("span", { class: "amb-row__sub" }, under) : null) : null,
      act ? icon("chevron", "amb-row__more") : null) : null];
  const tag = href ? "a" : click ? "button" : null;
  if (!tag) return h("li", { class: "amb-row" }, inside);
  return h("li", null, h(tag, { class: "amb-row" + (long ? " amb-row--long" : ""), href, type: click ? "button" : null, click, "aria-current": current ? "true" : null, "aria-label": label }, inside));
}
export const list = (rows, label) => h("ul", { class: "amb-list amb-list--card", "aria-label": label }, rows);
export const quiet = (text) => h("h2", { class: "amb-section amb-section--quiet" }, text);
export const section = (text, note) => h("h3", { class: "amb-section" }, text, note ? [" ", h("span", { class: "amb-section__note" }, note)] : null);
export const lede = ({ label, figure, line, acts }) => h("div", { class: "amb-lede" }, h("p", { class: "amb-lede__label" }, label), h("p", { class: "amb-lede__figure" }, figure),
  line ? h("p", { class: "amb-lede__line" }, line) : null, acts && acts.length ? h("p", { class: "amb-lede__acts" }, acts) : null);
export const notice = (title, text, warn, acts) => h("div", { class: "amb-notice" + (warn ? " amb-notice--warn" : ""), role: warn ? "alert" : null }, icon("info"),
  h("span", null, title ? h("span", { class: "amb-notice__title" }, title) : null, text, acts ? h("span", { class: "amb-notice__acts" }, acts) : null));
export const basis = (text) => h("p", { class: "amb-basis" }, text);
export const empty = (text) => h("p", { class: "amb-empty" }, text);

export const plate = (rows) => h("div", { class: "amb-plate" }, rows.filter(Boolean));
export const plateRow = (label, value, words = true) => h("div", { class: "amb-plate__row" }, h("span", { class: "amb-plate__text" }, h("span", { class: "amb-plate__label" }, label), h("span", { class: "amb-plate__value" + (words ? " amb-plate__value--words" : "") }, value)));
const DOTS = "\u2022\u2022\u2022\u2022";
export const grouped = (n) => String(n).replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");
export const ending = (n) => String(n || "").replace(/\s+/g, "").slice(-4);
export const masked = (n) => DOTS + " " + ending(n);
/** A number behind a tap. It shows for thirty seconds; while it shows, a tap copies it. `onShow` is for a card's face, which shows it too. */
export function secret(label, value, onShow) {
  let timer = 0;
  const val = h("span", { class: "amb-plate__value" }, masked(value)), act = h("span", { class: "amb-plate__act" }, "Show");
  const set = (on) => {
    clearTimeout(timer);
    el.setAttribute("data-state", on ? "full" : "masked");
    el.setAttribute("aria-label", on ? label + ", " + grouped(value) + ". Copy" : label + ", ending " + ending(value) + ", hidden. Show");
    val.textContent = on ? grouped(value) : masked(value); act.textContent = on ? "Copy" : "Show";
    if (onShow) onShow(on);
    if (on) timer = setTimeout(() => set(false), 30000);
  };
  const el = h("button", { type: "button", class: "amb-plate__row amb-secret", click: () => {
    if (el.getAttribute("data-state") !== "full") return set(true);
    self.Ambient.copy(String(value).replace(/\s+/g, "")).then(() => toast(label + " copied"), () => toast("Could not copy"));
  } }, h("span", { class: "amb-plate__text" }, h("span", { class: "amb-plate__label" }, label), val), act);
  set(false);
  return el;
}

/** A table whose columns are {head, num, day}; it stacks where there is no room. */
export function table({ caption, heads, rows, foot, long }) {
  const cells = (r, tag) => r.map((c, i) => {
    const o = heads[i];
    return i === 0 ? h("th", { scope: "row", "data-label": o.head }, c) : h(tag, { "data-label": o.head, class: o.num ? "is-num" : o.day ? "is-day" : null }, c);
  });
  return h("table", { class: "amb-table amb-table--stack" + (long && rows.length >= 10 ? " amb-table--long" : "") }, caption ? h("caption", null, caption) : null,
    h("thead", null, h("tr", null, heads.map((o) => h("th", { scope: "col", class: o.num ? "is-num" : o.day ? "is-day" : null }, o.head)))),
    h("tbody", null, rows.map((r) => h("tr", null, cells(r, "td")))), foot ? h("tfoot", null, h("tr", null, cells(foot, "td"))) : null);
}

const BAR = { 1: { w: 0.56, at: [0.22] }, 2: { w: 0.34, at: [0.14, 0.52] } };
/** Ambient's chart: an SVG in the data's own units, the figures as a table under it. `series` is [{name, values}] in cents. */
export function chart({ what, note, short, long, series, line, scale, floor = 0, said, head = "Month" }) {
  const n = short.length, steps = Math.round((scale.top - floor) / scale.step), whole = (c) => (c < 0 ? "\u2212" : "") + String(Math.round(Math.abs(c) / 100)).replace(/\B(?=(\d{3})+$)/g, ",");
  const marks = line ? series.map((s, k) => h("polyline", { class: "amb-series-" + (k + 1), points: s.values.map((v, i) => (i + 0.5) + "," + v).join(" ") }))
    : short.flatMap((_, i) => series.map((s, k) => h("rect", { class: "amb-series-" + (k + 1), x: +(i + BAR[series.length].at[k]).toFixed(2), y: 0, width: BAR[series.length].w, height: s.values[i] })));
  return h("figure", { class: "amb-chart" }, h("figcaption", { class: "amb-chart__title" }, what, note ? h("span", { class: "amb-chart__note" }, note) : null),
    h("div", { class: "amb-chart__plot" + (floor ? " amb-chart__plot--raised" : "") },
      h("ol", { class: "amb-chart__scale", "aria-hidden": "true" }, Array.from({ length: steps + 1 }, (_, i) => h("li", null, whole(scale.top - i * scale.step)))),
      h("svg", { class: "amb-chart__marks", viewBox: "0 0 " + n + " " + (scale.top - floor), preserveAspectRatio: "none", "aria-hidden": "true" }, h("g", { transform: "translate(0 " + scale.top + ") scale(1 -1)" }, marks)),
      h("ol", { class: "amb-chart__axis", "aria-hidden": "true" }, short.map((l) => h("li", null, l)))),
    series.length > 1 ? h("ul", { class: "amb-legend" + (line ? " amb-legend--lines" : "") }, series.map((s, k) => h("li", null, h("span", { class: "amb-legend__key amb-series-" + (k + 1) }), h("span", { class: "amb-legend__name" }, s.name)))) : null,
    h("details", { class: "amb-chart__figures" }, h("summary", null, "The figures"), h("table", { class: "amb-table" },
      h("thead", null, h("tr", null, h("th", { scope: "col" }, head), series.map((s) => h("th", { scope: "col", class: "is-num" }, s.name)))),
      h("tbody", null, long.map((l, i) => h("tr", null, h("th", { scope: "row" }, l), series.map((s) => h("td", { class: "is-num" }, money(s.values[i])))))))),
    said ? basis(said) : null);
}
export const meterRow = ({ title, sub, trail, max, value, label, mark, mood }) => h("li", { class: "amb-row amb-row--meter" }, mark ? thumb(mark, mood) : null,
  h("span", { class: "amb-row__text" }, h("span", { class: "amb-row__title" }, title), sub ? h("span", { class: "amb-row__sub" }, sub) : null),
  h("span", { class: "amb-row__trail" }, h("span", { class: "amb-row__amount" }, trail)), h("progress", { class: "amb-meter", max, value, "aria-label": label }));
export { amount };
