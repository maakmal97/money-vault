/* gate.js: everything that stands before an open vault: making it, bringing it back, unlocking it. */
import * as S from "./store.js?v=be1ecb2d3b59";
import * as K from "./passkey.js?v=be1ecb2d3b59";
import { random, cleanWords, drawWords, paperText, paperBytes } from "./crypto.js?v=be1ecb2d3b59";
import { WORDS } from "./words.js?v=be1ecb2d3b59";
import { h, icon, pill, plate, plateRow, toast, notice, list, row, $ } from "./dom.js?v=be1ecb2d3b59";
import { words as said } from "./say.js?v=be1ecb2d3b59";
import { showDay } from "./model.js?v=be1ecb2d3b59";
import { sheet, shut, busy, here } from "./sheet.js?v=be1ecb2d3b59";

const hero = (glyph, title, sub) => h("header", { class: "amb-hero amb-mesh vault-front" }, h("span", { class: "amb-glyph" }, icon(glyph)), h("h1", { class: "amb-hero__title", id: "top", tabindex: "-1" }, title), sub ? h("p", { class: "amb-hero__sub" }, sub) : null);
const hint = (t) => h("p", { class: "amb-field__hint" }, t);
const working = (button, words) => { const was = button.textContent; button.setAttribute("aria-disabled", "true"); button.textContent = words; return () => { button.removeAttribute("aria-disabled"); button.textContent = was; }; };
/* a secret he types has Ambient's eye inside it: ambient.js shows and hides it and keeps the phone's keyboard up. The label then stands
 * apart, tied by an id, or the eye would be read as part of the field's name */
let ids = 0;
const field = (label, attrs, under) => {
  const secret = attrs.type === "password", id = "gate-" + ++ids;
  const err = h("span", { class: "amb-field__error", role: "alert", hidden: true }), input = h("input", { class: "amb-input", type: "text", autocomplete: "off", autocapitalize: "none", spellcheck: "false", ...attrs });
  const put = secret ? h("span", { class: "amb-peek" }, input, h("button", { type: "button", class: "amb-peek__eye", "aria-pressed": "false", "aria-label": "Show the words" }, icon("eye"))) : input;
  if (secret) input.id = id;
  const box = h(secret ? "div" : "label", { class: "amb-field" }, h(secret ? "label" : "span", { class: "amb-field__label", for: secret ? id : null }, label), put, under ? h("span", { class: "amb-field__hint" }, under) : null, err);
  const wrong = (t) => { err.textContent = t || ""; err.hidden = !t; box.classList.toggle("is-error", !!t); if (t) { input.setAttribute("aria-invalid", "true"); input.focus(); } else input.removeAttribute("aria-invalid"); };
  input.addEventListener("input", () => wrong(""));
  return { box, input, wrong };
};
const formOf = (go, ...kids) => h("form", { class: "amb-form", novalidate: true, submit: (e) => { e.preventDefault(); const b = e.target.querySelector("[type=submit]"); if (b.getAttribute("aria-disabled") !== "true") go(b); } }, kids);
const submit = (label) => h("button", { type: "submit", class: "amb-pill amb-pill--accent amb-pill--block" }, label);

/** The ways in as one panel, for the lock screen and for a change that needs the raw key again. `then(raw)` has it for that one act. */
function panel(copy, then, first, before) {
  const wraps = copy ? copy.keysDoc.wraps : S.ways(), keys = K.can() ? wraps.filter((w) => w.kind === "passkey") : [];
  /* `before` runs once he has answered and before his answer is judged: a passkey must be asked straight from the tap */
  const raw = async (kind, secret, id) => { if (before) await before(); return (copy ? S.rawFrom(copy, kind, secret, id) : S.rawKey(kind, secret, id)); };
  let paper = false;
  const box = h("div", { class: "vault-gate" });
  const finish = async (r, wrong) => { try { await then(r); } catch (e) { wrong(typeof e === "string" ? e : said(e)); } finally { r.fill(0); } };
  const draw = () => {
    const f = paper ? field("Paper key", { autocapitalize: "characters" }, "14 groups of 4. Small letters and missing spaces are fine.") : field("Your six words", { type: "password", name: "vault-words" });
    const key = keys.length ? h("button", { type: "button", class: "amb-pill amb-pill--accent amb-pill--block", click: async () => {
      const done = working(key, "Waiting for you");
      try { const u = await K.use(keys), r = await raw("passkey", u.secret, u.id); u.secret.fill(0); if (r) await finish(r, bad); else bad("That passkey does not open this vault."); } catch (e) { bad(e.code ? said(e) : K.said(e)); } finally { done(); }
    } }, icon("key", "amb-icon--sm"), "Use the passkey") : null;
    const note = h("p", { class: "amb-field__error", role: "alert", hidden: true }), bad = (t) => { note.textContent = t; note.hidden = false; };
    box.replaceChildren(...(key ? [h("div", { class: "amb-form" }, key, note, h("p", { class: "amb-or" }, "or"))] : []), formOf(async (b) => {
      if (!f.input.value.trim()) return f.wrong(paper ? "Type the key from the paper." : "Type your six words.");
      const secret = paper ? await paperBytes(f.input.value) : f.input.value;
      if (!secret) return f.wrong("That is not the whole key, or one letter is wrong.");
      const done = working(b, "Opening");
      try { const r = await raw(paper ? "paper" : "pass", secret); if (!r) { f.wrong(paper ? "That key does not open this vault." : "Those words do not open this vault."); return; } f.input.value = ""; await finish(r, f.wrong); } catch (e) { f.wrong(said(e)); } finally { done(); }
    }, f.box, h("button", { type: "submit", class: "amb-pill amb-pill--block" + (key ? " amb-pill--quiet" : " amb-pill--accent") }, first || "Unlock"),
    h("button", { type: "button", class: "amb-pill amb-pill--quiet amb-pill--block", click: () => { paper = !paper; draw(); box.querySelector("input").focus(); } }, paper ? "Use my six words" : "Use the paper key")));
  };
  draw();
  return box;
}

/** The lock screen. The store is read again before a way in is judged: a key changed since this page last read it would be told wrong and
 *  the one it replaced right. With no connection the copy held here still opens, but not where which paper holds is the very question. */
export function lockScreen({ onOpen, onBring, why, left }) {
  return [hero("lock", "Vault locked", why || "Nothing opens it but you"),
    left ? h("div", { class: "amb-stack amb-wrap amb-wrap--narrow" }, notice(left[0], " " + left[1], true)) : null,
    panel(null, async (raw) => { await S.unlock(raw); onOpen(); }, "Unlock", async () => { try { await S.fetchSealed(); } catch (e) { if (left || e.code !== "offline") throw e; } }),
    h("div", { class: "amb-form" }, hint("It locks after five minutes without a touch, and once it has been left for a minute. What it holds is opened on this device only."),
      pill("Bring a saved copy back", onBring, "quiet block"))];
}
/** The raw key once more, for a change to the ways in. */
export function askAgain(title, why, then) {
  sheet({ title, body: [h("p", { class: "vault-note" }, why), panel(null, async (raw) => { if (S.isOpen() && here() === mine) await then(raw); }, "Go on")] });
  const mine = here();
}

/* ---- a new secret on the screen ----
 * While one is being copied to paper the screen is kept awake and the vault waits longer before it locks. If it locks all the same, the
 * lock screen says which paper to keep. */
let held = null, awake = null;
export const holding = () => !!held;
function hold(what) {
  held = { what, flying: false, unsure: false };
  if (navigator.wakeLock) navigator.wakeLock.request("screen").then((w) => { if (held) awake = w; else w.release(); }, () => {});
}
function letGo() { held = null; if (awake) awake.release().catch(() => {}); awake = null; }
/** What was being changed as the vault locked, in words for the lock screen, or null. */
export function cutShort() {
  if (!held) return null;
  const { what, flying, unsure } = held; letGo();
  return flying || unsure ? ["Keep both papers for now.", "The new " + what + " may or may not have been saved. Try it on the lock screen: if it opens the vault, throw the old one away."]
    : ["The new " + what + " was not saved.", "It locked first. Throw that paper away: the old one still opens the vault."];
}
/* a change to a way in, from the last button to the answer: the sheet stays, and what is said is what is known */
async function change(work) {
  const now = held || {}, mine = here();
  now.flying = true; busy(true);
  try { await work(); if (held === now) letGo(); } catch (e) {
    if (e.code === "unsure") now.unsure = true;      /* and it stays so until a change is known to have landed: keeping both is never wrong */
    throw e.code === "unsure" ? "The connection dropped before the answer came. Keep both papers. Press again when there is signal." : said(e) + (now.unsure ? " Keep both papers until it is." : "");
  } finally { now.flying = false; if (here() === mine) busy(false); }
}
/* the sheet shut by hand: where a change may have landed he is told so before he goes on */
function gaveUp() {
  if (!held || !held.unsure) return letGo();
  const [title, text] = cutShort();
  sheet({ title, body: h("p", { class: "vault-note" }, text), foot: pill("I have both", () => shut(), "block") });
}

/* ---- the first time ---- */

const numbered = (ws) => plate(ws.map((w, i) => plateRow("Word " + (i + 1), w)));
/* a secret shown, then typed back, then used. `on` may throw words to show under the field. */
function copied({ show, wrote, label, attrs, under, right, wrong, action, again, on }) {
  const f = field(label, attrs, under), next = pill(wrote, () => { show.hidden = true; next.hidden = true; check.hidden = false; f.input.focus(); }, "accent block");
  const back = h("button", { type: "button", class: "amb-pill amb-pill--quiet amb-pill--block", click: () => { show.hidden = false; next.hidden = false; check.hidden = true; } }, again);
  const check = formOf(async (b) => {
    if (!right(f.input.value)) return f.wrong(wrong);
    const done = working(b, "Sealing"); back.hidden = true;
    try { await on(); } catch (e) { f.wrong(typeof e === "string" ? e : said(e)); } finally { done(); back.hidden = false; }
  }, f.box, submit(action), back);
  check.hidden = true;
  return [show, next, check];
}
const wordsStep = (ws, on) => copied({ show: h("div", { class: "vault-block" }, numbered(ws)), wrote: "I have written them down", label: "Type the six words back", attrs: { type: "text" }, under: "In their order, from the paper and not from this screen",
  right: (t) => cleanWords(t) === ws.join(" "), wrong: "Not quite the same. Look at the paper again.", action: "They match", again: "Show the words again", on });
const same = (s) => s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
function paperStep(text, on) {
  const groups = text.split(" ");
  return copied({ show: plate([0, 1, 2, 3, 4, 5, 6].map((i) => plateRow("Line " + (i + 1), groups.slice(i * 2, i * 2 + 2).join(" "), false))), wrote: "I have written it down", label: "Type the last two groups", attrs: { autocapitalize: "characters" }, under: "From the paper",
    right: (t) => same(t) === groups.slice(12).join(""), wrong: "Not the same. Look at the paper again.", action: "It matches", again: "Show the key again", on });
}
/* a passkey, one question a tap: some phones make it on the first and give its secret on a second. One whose keeper gives none may hold
 * the secret itself, where he says so; one that gives nothing back is let go, so the next tap makes another, elsewhere */
function faceStep(raw, on) {
  let made = null;
  const say = h("p", { class: "amb-field__error", role: "alert", hidden: true }), offer = h("div", { class: "vault-block" });
  const where = hint("If the phone asks where to save it, " + K.keeper() + " is sure to work.");
  const keep = async (secret, more) => { busy(true); try { await S.setWay(raw, "passkey", secret, more); } finally { secret.fill(0); busy(false); } on(); };
  const wrong = (e) => { say.textContent = e.code ? said(e) : K.said(e); say.hidden = false; };
  const choose = (secret, more) => {
    button.hidden = where.hidden = true;
    const yes = pill("Use it this way", async () => { if (yes.getAttribute("aria-disabled") === "true") return; const done = working(yes, "Sealing"); try { await keep(secret.slice(), { ...more, by: "id" }); secret.fill(0); } catch (e) { wrong(e); } finally { done(); } }, "accent block");
    const no = pill("Save it somewhere else", () => { secret.fill(0); made = null; offer.replaceChildren(); button.textContent = "Set up the passkey"; button.hidden = where.hidden = false; say.hidden = true; button.focus(); }, "quiet block");
    offer.replaceChildren(notice("This password manager needs another way.", " It cannot give the vault a key, so the vault would keep one inside the passkey. Whoever can use the passkeys in that app, and sign in here, could open the vault. It works on every phone that app is on."), yes, no);
    yes.focus({ preventScroll: true });
  };
  const button = pill("Set up the passkey", async () => {
    if (button.getAttribute("aria-disabled") === "true") return;
    const done = working(button, "Waiting for you"); let next = null; say.hidden = true;
    try {
      let got;
      if (made) got = await K.secretOf(made);
      else { made = await K.make(K.deviceName(), S.ways("passkey")); got = made; }
      if (!got.secret) { next = "Once more, to finish"; return; }
      if (got.by === "id") choose(got.secret, made.more); else await keep(got.secret, made.more);
    } catch (e) { wrong(e); if (e.name === "prf") { made = null; next = "Try again"; } else if (made) next = "Try again, to finish"; } finally { done(); if (next) button.textContent = next; }
  }, "accent block");
  return [button, offer, say, where];
}

/* what came back, said over the open vault: a file that is nowhere is named, never left to be found out later */
function backWith({ records, files, missing }) {
  if (!S.isOpen()) return;
  const n = (k, w) => k + " " + w + (k === 1 ? "" : "s");
  sheet({ title: "The vault is back", body: [h("p", { class: "vault-note" }, n(records, "record") + (files || missing.length ? " and " + n(files, "file") : "") + "."),
    missing.length ? notice(n(missing.length, "file") + " could not be brought back.", " " + missing.map((r) => r.data.file.name).join(", ") + ". The statements themselves are here. A full backup, if you saved one, holds the files.", true) : null], foot: pill("Go on", () => shut(), "block") });
}

export function setupScreen({ onOpen, over, onBack, onStands }) {
  const at = h("div", { class: "vault-steps" });
  const go = (...kids) => { at.replaceChildren(...kids.flat(2).filter(Boolean)); const top = $("top"); $("screen").scrollTop = 0; if (top) top.focus({ preventScroll: true }); };
  const stack = (...kids) => h("div", { class: "amb-stack amb-wrap amb-wrap--narrow" }, kids);
  const intro = () => go(hero("lock", "Make your vault", "Everything in it is sealed on your phone first"), stack(
    notice("Have a pen and paper.", " You will write down six words and one long key. They are the only ways in: nobody, Claude included, can open the vault or reset it for you."),
    pill("Begin", words, "accent block"), pill("I have a copy to bring back", bring, "quiet block")));
  const words = () => {
    const ws = drawWords(WORDS, 6);
    go(hero("key", "Your six words", "Step 1 of 3. They open the vault on any device"), stack(wordsStep(ws, () => paper(ws)), hint("Write them on paper. A screenshot or a note on the phone is a copy anyone with the phone can read.")));
  };
  const paper = async (ws) => {
    const key = random(32), text = await paperText(key);
    go(hero("doc", "Your paper key", "Step 2 of 3. For the day the words are lost"), stack(paperStep(text, async () => { try { await S.create(ws.join(" "), key); } catch (e) { if (e.code === "moved") return onStands(); throw e; } await face(ws.join(" ")); }), hint("Keep it somewhere other than the words, and not in this phone's case.")));
  };
  const face = async (ws) => {
    if (!K.can()) return onOpen();
    const raw = await S.rawKey("pass", ws), end = () => { raw.fill(0); onOpen(); };
    go(hero("check", "The vault is made", "Step 3 of 3. A passkey, so you need not type the words here"), stack(faceStep(raw, () => { toast("Passkey added"); end(); }), pill("Not now", end, "quiet block")));
  };
  const bring = async () => {
    const say = h("p", { class: "amb-field__error", role: "alert", hidden: true }), rows = h("div", { class: "vault-block" }), wrong = (t) => { say.textContent = t; say.hidden = false; };
    const open = (copy, files, night) => {
      if (!copy.keysDoc || !copy.idx) return wrong("That is not a copy of a vault.");
      const at = h("p", { class: "amb-field__hint", role: "status" });
      go(hero("key", "Open the copy", "From " + showDay(String(copy.at).slice(0, 10)) + ", " + copy.recs.length + " records" + (files.size ? " and " + files.size + (files.size === 1 ? " file" : " files") : "")), stack(
        over ? notice("It takes the place of what stands now.", " What it replaces is kept 30 days, in Settings under Changed or deleted.", true) : null,
        !files.size && !night ? notice("This copy holds records alone.", " The files kept with statements come back only if the store still has them.") : null, hint("Use the words, paper key or passkey the vault had on that day."), at),
      panel(copy, async (raw) => { const got = await S.restore(copy, raw, files, (i, n) => { at.textContent = "Putting back file " + i + " of " + n; }); onOpen(); backWith(got); }, "Bring it back"), stack(pill("Back", bring, "quiet block"))); };
    const input = h("input", { class: "amb-vh", type: "file", "aria-label": "Choose a saved copy", change: async () => { const f = input.files[0]; input.value = ""; if (!f) return; say.hidden = true;
      try { const { copy, files } = await S.readBackup(f); open(copy, files); } catch (e) { wrong(e.code === "shape" ? "That is not a copy of a vault." : said(e)); } } });
    go(hero("inbox", "Bring a vault back", "From a backup you saved, or a night's copy"), stack(h("label", { class: "amb-drop" }, icon("upload"), h("span", { class: "amb-drop__title" }, "Choose a saved copy"), h("span", { class: "amb-drop__hint" }, "The sealed file you saved from Settings"), input), say, rows, pill("Back", onBack || intro, "quiet block")));
    try {
      const cs = await S.copies();
      rows.replaceChildren(cs.length ? list(cs.slice(0, 35).map((c) => row({ title: showDay(c.day), sub: c.recs + " records", click: async () => { try { const t = await S.nightCopy(c.day); if (rows.isConnected) open(S.readCopy(t), new Map(), true); } catch (e) { wrong(said(e)); } } })), "Nightly copies") : hint("There are no nightly copies in the store."));
    } catch (e) { wrong(said(e)); }
  };
  queueMicrotask(over ? bring : intro);
  return [at];
}

/* ---- the ways in, changed (from Settings) ---- */

export function newPasskey(done) {
  askAgain("Add a passkey", "Open the vault once more, then make the passkey.", async (raw) => {
    if (!S.isOpen()) return;      /* it locked while the way in was worked out: nothing opens over that */
    const key = raw.slice(); let mine = null;
    sheet({ title: "Add a passkey", onClose: () => key.fill(0), body: [h("p", { class: "vault-note" }, "On this device " + K.gesture() + " will open the vault from now on."), faceStep(key, () => { if (!S.isOpen()) return; shut(mine); toast("Passkey added"); done(); })] });
    mine = here();
  });
}
function newSecret(title, what, make, done) {
  askAgain("New " + what, "Open the vault once more. The old one stops opening it as soon as the new one is in. A copy you saved before then still opens with the old.", async (raw) => {
    const key = raw.slice(), [kind, secret, step] = await make();
    if (!S.isOpen()) return key.fill(0);
    hold(what);
    sheet({ title, onClose: () => { key.fill(0); if (S.isOpen()) gaveUp(); }, body: step(async () => { const mine = here(); await change(() => S.setWay(key, kind, secret)); if (!S.isOpen() || held) return; shut(mine); toast("The new " + what + " is in"); done(); }) });
  });
}
export const newWords = (done) => newSecret("Your new six words", "set of words", async () => { const ws = drawWords(WORDS, 6); return ["pass", ws.join(" "), (on) => wordsStep(ws, on)]; }, done);
export const newPaper = (done) => newSecret("Your new paper key", "paper key", async () => { const bytes = random(32), text = await paperText(bytes); return ["paper", bytes, (on) => paperStep(text, on)]; }, done);
