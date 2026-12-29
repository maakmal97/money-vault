/* settings.js: the ways in, the copies, what was changed or deleted, the sorting rules, and out. */
import * as S from "./store.js?v=be1ecb2d3b59";
import * as K from "./passkey.js?v=be1ecb2d3b59";
import * as G from "./gate.js?v=be1ecb2d3b59";
import { h, icon, pill, toast, list, row, quiet, basis, notice, empty, plate, plateRow } from "./dom.js?v=be1ecb2d3b59";
import { words as said } from "./say.js?v=be1ecb2d3b59";
import { sheet, shut, here } from "./sheet.js?v=be1ecb2d3b59";
import { offer, rulesTo } from "./edit.js?v=be1ecb2d3b59";
import { showDay, dayOf } from "./model.js?v=be1ecb2d3b59";
import { rules, ownerName, period } from "./places.js?v=be1ecb2d3b59";
import { bring } from "./bring.js?v=be1ecb2d3b59";

const group = (head, rows, foot) => h("div", { class: "amb-settings" }, h("h2", { class: "amb-settings__head" }, head), h("ul", { class: "amb-settings__list" }, rows.filter(Boolean).map((x) => h("li", null, x))), foot ? h("p", { class: "amb-settings__foot" }, foot) : null);
const opens = (name, value, click) => h("button", { type: "button", class: "amb-setting", click }, h("span", { class: "amb-setting__name" }, name), value ? h("span", { class: "amb-setting__value" }, value) : null, icon("next", "amb-icon--sm"));
const goes = (name, value, href) => h("a", { class: "amb-setting", href }, h("span", { class: "amb-setting__name" }, name), value ? h("span", { class: "amb-setting__value" }, value) : null, icon("next", "amb-icon--sm"));
const day = (iso) => showDay(dayOf(new Date(iso)));

export function settingsPlace(part, { redraw, lock }) {
  if (part === "history") return historyPart(redraw);
  if (part === "rules") return rulesPart(redraw);
  if (part === "copies") return copiesPart();
  const keys = S.ways("passkey"), pass = S.ways("pass")[0], paper = S.ways("paper")[0];
  return { mood: "slate", title: "Settings", kicker: "Ways in, copies, rules", list: [
    group("Ways in", [...keys.map((k) => opens(k.label || "A passkey", "Added " + day(k.at), () => dropKey(k, redraw))),
      K.can() ? h("button", { type: "button", class: "amb-action", click: () => G.newPasskey(redraw) }, "Add a passkey for this device") : null,
      opens("Six words", "Made " + day(pass.at), () => G.newWords(redraw)), opens("Paper key", "Made " + day(paper.at), () => G.newPaper(redraw))],
    "Lose every way in and nobody can open the vault, Claude and Cloudflare included."),
    group("Copies", [h("button", { type: "button", class: "amb-action", click: backupNow }, "Save a full backup now"), goes("Nightly copies", null, "#/settings/copies"), goes("Changed or deleted", "30 days", "#/settings/history")],
      "A backup holds every record and every statement's file, sealed. It opens only with the words, paper key or passkey the vault had on that day."),
    group("Records", [h("button", { type: "button", class: "amb-action", click: () => bring() }, "Bring in a pack"), goes("Sorting rules", String(rules().length), "#/settings/rules")],
      "A pack is one file with many records and statements in it, such as Claude makes from your mail. You see each before it is sealed."),
    group("This device", [h("button", { type: "button", class: "amb-action", click: () => lock() }, "Lock the vault"), h("a", { class: "amb-action", href: "/cdn-cgi/access/logout" }, "Sign out")], "The sign-in lasts 24 hours. The vault's own lock is apart from it."),
  ], record: null };
}
function dropKey(k, redraw) {
  const say = h("p", { class: "amb-field__error", role: "alert", hidden: true });
  sheet({ title: k.label || "A passkey", body: [h("p", { class: "vault-note" }, "Added " + day(k.at) + ". Take it out and that passkey no longer opens the vault. A copy made before today still opens with it."), say],
    foot: [pill("Take it out", async () => { const mine = here(); try { await S.dropWay(k.id); shut(mine); toast("Passkey taken out"); redraw(); } catch (e) { say.textContent = said(e); say.hidden = false; } }, "danger block"), pill("Keep it", () => shut(), "quiet block")] });
}
let making = false;
async function backupNow(e) {
  if (making) return;
  const b = e.currentTarget, was = b.textContent; making = true; b.setAttribute("aria-disabled", "true"); b.textContent = "Making the backup";
  try {
    const got = await S.backup((i, n) => { b.textContent = "File " + i + " of " + n; }), many = (k, w) => k + " " + w + (k === 1 ? "" : "s");
    if (!S.isOpen()) return;
    offer("vault-backup-" + dayOf(new Date()) + ".vault", "application/octet-stream", got.blob, many(got.records, "record") + " and " + many(got.files, "file") + ", " + sizeOf(got.blob.size) + ", sealed. Keep it somewhere that is not this phone: without a way in it is noise.",
      got.missing.length ? notice(many(got.missing.length, "file") + " could not be had from the store.", " " + got.missing.map((r) => r.data.file.name).join(", ") + ". Everything else is in it.", true) : null);
  } catch (x) { if (S.isOpen()) toast(said(x)); } finally { making = false; b.removeAttribute("aria-disabled"); b.textContent = was; }
}
const sizeOf = (n) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1) + " MB");
/* a part whose rows come from the store: drawn at once, filled when they arrive */
function arriving(get, draw) {
  const box = h("div", { class: "vault-block" }, h("p", { class: "amb-empty", role: "status" }, "Reading"));
  get().then((x) => box.replaceChildren(draw(x)), (e) => box.replaceChildren(notice("Could not read it.", " " + said(e), true)));
  return box;
}
function copiesPart() {
  const late = (cs) => cs.length && Date.now() - Date.parse(cs[0].day + "T18:17:00Z") > 50 * 3600000;
  return { mood: "slate", title: "Nightly copies", back: "#/settings", list: [arriving(() => Promise.all([S.copies(), S.stored()]), ([cs, fs]) => h("div", { class: "vault-block" },
    late(cs) ? notice("The last copy is from " + showDay(cs[0].day) + ".", " One should be made each night. Save a backup now, and tell Claude.", true) : null,
    fs.length ? plate([plateRow("Statement files", String(fs.length)), plateRow("With a second copy", String(fs.filter((f) => f.second).length) + (fs.some((f) => !f.second) ? ", the rest tonight" : ""))]) : null,
    cs.length ? list(cs.map((c) => row({ title: showDay(c.day), sub: c.recs + " records", trail: Math.max(1, Math.round(c.size / 1024)) + " KB", click: async () => { try { offer("vault-copy-" + c.day + ".json", "application/json", await S.nightCopy(c.day), "The sealed copy of the records on " + showDay(c.day) + ". The files are not in it: a full backup holds those."); } catch (e) { toast(said(e)); } } })), "Nightly copies") : empty("The first is made tonight."))),
    basis("One a night, kept 35 days, sealed, in two places. Both are in the Cloudflare account the vault is in, so save a full backup outside it now and then.")], record: null };
}
const named = (r) => (r.kind === "statement" ? "Statement, " + ownerName(r.data.owner) : r.kind === "rules" ? "Sorting rules" : r.data.name);
function historyPart(redraw) {
  const rows = (rs, word) => list(rs.map((r) => row({ title: named(r), sub: r.kind === "statement" ? period(r.data) : null, trail: word, under: day(r.old), click: () => back(r, redraw) })), word);
  return { mood: "slate", title: "Changed or deleted", back: "#/settings", list: [arriving(S.history, (rs) => {
    const gone = rs.filter((r) => r.gone), was = rs.filter((r) => !r.gone);
    return rs.length ? h("div", { class: "vault-block" }, gone.length ? [quiet("Deleted"), rows(gone, "Deleted")] : null, was.length ? [quiet("Changed"), rows(was, "Changed")] : null) : empty("Nothing was changed or deleted in 30 days.");
  }), basis("Everything deleted in 30 days, and the newest 200 earlier versions. Bring one back and it stands as the current one; what it replaces joins this list.")], record: null };
}
function back(r, redraw) {
  const say = h("p", { class: "amb-field__error", role: "alert", hidden: true }); let on = (S.get(r.id) || { rev: 0 }).rev;
  sheet({ title: named(r), body: [h("p", { class: "vault-note" }, r.gone ? "Deleted on " + day(r.old) + ". Bring it back as it was?" : "As it was until " + day(r.old) + ". Put it in place of what stands now?"), r.kind === "statement" && !S.get(r.data.owner) ? notice("Its account is deleted too.", " Bring that back first, or this has nowhere to stand.") : null, say],
    foot: [pill("Bring it back", async () => { const mine = here(); try { await S.putBack(r, on); if (!S.isOpen()) return; shut(mine); toast("Brought back"); redraw(); } catch (e) { if (e.code === "clash") { on = (S.get(r.id) || { rev: 0 }).rev; redraw(); } say.textContent = said(e); say.hidden = false; } }, "block"), pill("Leave it", () => shut(), "quiet block")] });
}
function rulesPart(redraw) {
  const rs = rules();
  return { mood: "slate", title: "Sorting rules", back: "#/settings", list: [rs.length ? list(rs.map((r, i) => row({ title: r.has, trail: r.cat, click: () => sheet({ title: r.has, body: h("p", { class: "vault-note" }, "Every line with these words counts as " + r.cat + ", unless the line says otherwise."),
    foot: [pill("Take the rule out", async (e) => { const mine = here(); try { await S.save(rulesTo(rs.filter((_, k) => k !== i))); shut(mine); toast("Rule taken out"); redraw(); } catch (x) { shut(mine); toast(said(x)); } }, "danger block"), pill("Keep it", () => shut(), "quiet block")] }) })), "Sorting rules") : empty("None yet."),
    quiet("How one is made"), basis("Open a statement, tap a line, say what it was for and choose Every line like it.")], record: null };
}
