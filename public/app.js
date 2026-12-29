/* app.js: the session. Which screen stands, when the vault locks, and nothing of what it holds. */
import * as S from "./store.js?v=be1ecb2d3b59";
import { h, icon, circle, notice, pill, toast, $ } from "./dom.js?v=be1ecb2d3b59";
import { lockScreen, setupScreen, holding, cutShort } from "./gate.js?v=be1ecb2d3b59";
import { accountsPlace, cardsPlace, loansPlace, statementsPlace, analysisPlace } from "./places.js?v=be1ecb2d3b59";
import { settingsPlace } from "./settings.js?v=be1ecb2d3b59";
import { wireSheet, shut, draft } from "./sheet.js?v=be1ecb2d3b59";
import { wireEdits, reopen } from "./edit.js?v=be1ecb2d3b59";
import { forget } from "./bring.js?v=be1ecb2d3b59";
import { words } from "./say.js?v=be1ecb2d3b59";

const IDLE = 5 * 60 * 1000, COPYING = 20 * 60 * 1000, AWAY = 60 * 1000;
const PLACES = { accounts: accountsPlace, cards: cardsPlace, loans: loansPlace, statements: statementsPlace, analysis: analysisPlace };
const wide = matchMedia("(min-width: 960px)");
let phase = "start", kept = null, told = null, away = 0, idle = 0;
const scrolls = new Map();

const where = () => { const [place, id] = location.hash.replace(/^#\/?/, "").split("/"); return { place: PLACES[place] || place === "settings" ? place : "accounts", id: /^[0-9a-z]{1,32}$/.test(id || "") ? id : null }; };
const mood = (m) => self.Ambient.mood(m, $("shell"));
const stand = (kids) => $("screen").replaceChildren(...[kids].flat(4).filter((x) => x !== null && x !== undefined && x !== false));

/* ---- an open vault's screen ---- */
let drawn = "";
function draw(focus) {
  if (phase !== "open") return;
  const at = where(), p = at.place === "settings" ? settingsPlace(at.id, { redraw: () => draw(), lock }) : PLACES[at.place](at.id, draw);
  if (at.place !== "settings" && at.id && !S.get(at.id)) { history.replaceState(null, "", "#/" + at.place); return draw(); }
  const key = at.place + "/" + (at.id || ""), scr = $("screen"), pane = () => scr.querySelector(".amb-split > .amb-stack");
  if (drawn && drawn !== key) scrolls.set(drawn, scr.scrollTop);
  const listAt = pane() ? pane().scrollTop : 0, samePlace = drawn.split("/")[0] === at.place, hereAt = scr.scrollTop;
  mood(p.mood);
  const stack = (kids) => h("div", { class: "amb-stack" }, kids);
  const hero = h("header", { class: "amb-hero amb-hero--compact amb-hero--title amb-hero--lead amb-mesh" }, p.kicker ? h("p", { class: "amb-hero__kicker" }, p.kicker) : null, h("h1", { class: "amb-hero__title", id: "top", tabindex: "-1" }, p.title));
  const old = S.stale() ? h("div", { class: "amb-stack" }, notice("This is an older copy than this device has seen.", " Either the vault was brought back from a copy, or something is serving an old one. If you did not bring it back, change nothing here.", true, [pill("I brought it back", async () => { await S.acceptStale(); draw(); }, "sm")])) : null;
  const back = p.back || (p.record ? "#/" + at.place : null);
  const alone = !wide.matches && (p.record || p.back);   /* on a phone a record, or a part of Settings, has the screen to itself */
  if (alone) stand([old, stack(p.record || [h("h1", { class: "amb-section", id: "record", tabindex: "-1" }, p.title), p.list])]);
  else if (!wide.matches) stand([hero, old, stack(p.list)]);
  else if (at.place === "settings" || at.place === "analysis") stand([hero, old, h("div", { class: "amb-wrap vault-wide" }, stack(p.list))]);
  else stand([hero, old, h("div", { class: "amb-split amb-split--panes" + (p.record ? "" : " amb-split--alone") }, stack(p.list), p.record ? stack(p.record) : null)]);
  $("bar").replaceChildren(back && (!wide.matches || p.back) ? h("a", { class: "amb-circle", href: back, "aria-label": "Back" }, icon("back")) : h("span"),
    h("div", { class: "amb-appbar__group" }, h("a", { class: "amb-circle", href: "#/settings", "aria-label": "Settings", "aria-current": at.place === "settings" ? "page" : null }, icon("more")), circle("lock", "Lock the vault", () => lock())));
  for (const a of $("dock").querySelectorAll(".amb-tab")) if (a.getAttribute("href") === "#/" + at.place) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  scr.classList.toggle("vault-record", !!alone);
  if (pane() && samePlace) pane().scrollTop = listAt;
  scr.scrollTop = drawn === key ? hereAt : scrolls.get(key) && !p.record ? scrolls.get(key) : 0;
  if (focus && $(focus)) $(focus).focus({ preventScroll: true });
  else if (drawn !== key && drawn) { const t = $("record") || $("top"); if (t) t.focus({ preventScroll: true }); }
  document.title = p.title + ", Money Vault";
  drawn = key;
}

/* ---- the lock ---- */
function reset() { clearTimeout(idle); if (phase === "open") idle = setTimeout(left, IDLE); }
/* a new key being copied onto paper is not a vault that was left: that alone may take twenty */
function left() { if (holding()) idle = setTimeout(() => lock("It was left for a while"), COPYING - IDLE); else lock("It was left for five minutes"); }
async function lock(why) {
  if (phase !== "open") return;
  phase = "locked"; clearTimeout(idle);
  const d = draft(), sealing = d ? S.sealDraft(d) : null;
  const cut = cutShort();
  S.lock(); forget(); shut(); drawn = ""; scrolls.clear(); hush();
  closed(why, cut);
  kept = sealing ? await sealing : null;
}
/* a toast and the words read aloud may name what was just saved: they go with the rest */
function hush() {
  const t = document.querySelector("[data-amb-toast]"); t.classList.remove("is-on"); t.querySelector(".amb-toast__text").textContent = "";
  try { t.hidePopover(); } catch (e) { /* it was not up */ }
  self.Ambient.say("");
}
async function opened() {
  phase = "open"; told = null; chrome(true); reset();
  if (!location.hash) history.replaceState(null, "", "#/accounts");
  draw("top");
  if (kept) { const box = kept; kept = null; const d = await S.openDraft(box); if (d && !reopen(d)) toast("What you were typing about has changed since"); }
}
const chrome = (on) => { $("dock").hidden = !on; $("bar").hidden = !on; $("screen").classList.toggle("amb-screen--docked", on); $("screen").classList.remove("vault-record"); };
function closed(why, cut) { told = cut || told; chrome(false); mood("slate"); document.title = "Money Vault"; stand(lockScreen({ onOpen: opened, why, left: told, onBring: () => bring(true) })); $("screen").scrollTop = 0; }
function bring(over) { chrome(false); mood("slate"); stand(setupScreen({ onOpen: opened, over, onBack: () => closed() })); }
/* a vault was made from another page while this one stood at the making: the store kept the first, and what this page showed is nothing */
async function stands() {
  try { if (!await S.fetchSealed()) return; } catch (e) { return trouble(e); }
  phase = "locked";
  closed(null, ["This vault was already made.", "It opens with the words and paper key you wrote down the first time. Any this page showed you since open nothing: throw those away."]);
}
function trouble(e) {
  phase = "stopped"; chrome(false); mood("slate"); document.title = "Money Vault";
  stand([h("header", { class: "amb-hero amb-mesh" }, h("span", { class: "amb-glyph" }, icon("info")), h("h1", { class: "amb-hero__title" }, "Not opened"), h("p", { class: "amb-hero__sub" }, words(e))), h("div", { class: "amb-form" }, pill(e.code === "signedout" ? "Sign in" : "Try again", () => location.reload(), "accent block"))]);
}
async function begin(why) {
  try { if (await S.fetchSealed()) { phase = "locked"; closed(why); } else { phase = "setup"; chrome(false); mood("slate"); stand(setupScreen({ onOpen: opened, onStands: stands })); } } catch (e) { trouble(e); }
}

/* a page left open on a phone for weeks would never meet a repair: a locked one that comes back reads which build is live, once for each */
async function moved() {
  const mine = document.querySelector("meta[name=build]").content, r = await fetch("./rev.json", { cache: "no-store", redirect: "manual" });
  if (!r.ok) return false;
  const { id } = await r.json();
  if (id === mine || sessionStorage.getItem("qv:build") === id) return false;
  sessionStorage.setItem("qv:build", id);
  return true;
}
/* what stands on the screen is gone the moment the page is left, so the phone's switcher shows nothing; it locks a minute on */
document.addEventListener("visibilitychange", async () => {
  document.body.classList.toggle("is-away", document.hidden);
  if (document.hidden) { away = Date.now(); if (phase === "open") { clearTimeout(idle); idle = setTimeout(() => lock("You were away for a minute"), AWAY); } return; }
  if (phase === "open" && Date.now() - away >= AWAY) await lock("You were away for a minute");
  if (phase === "open") { reset(); try { if (await S.refresh()) draw(); } catch (e) { if (e.code === "signedout") { toast(words(e)); } else if (e.code !== "offline") { lock(words(e)); } } }
  else if (phase === "setup") { if (S.isOpen()) return; try { if (await S.fetchSealed() && !S.isOpen()) await stands(); } catch (e) { /* it is told at the last step */ } }
  else if (phase === "locked") { try { if (!kept && !told && await moved()) return location.reload(); await S.fetchSealed(); } catch (e) { if (e.code === "signedout") trouble(e); } }
});
addEventListener("pagehide", () => { document.body.classList.add("is-away"); });
addEventListener("pageshow", (e) => { document.body.classList.toggle("is-away", document.hidden); if (e.persisted) lock("You came back to it"); });
for (const t of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(t, () => { if (phase === "open" && !document.hidden) reset(); }, { passive: true, capture: true });
addEventListener("hashchange", () => draw());
wide.addEventListener("change", () => draw());
wireSheet();
wireEdits((to) => { if (location.hash === to) draw(); else location.hash = to; }, () => draw());
begin();
