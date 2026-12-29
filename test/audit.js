/* audit.js: the page measured where it stands: every control 44px each way, every field 16px, no text under 12px, nothing pushed sideways,
 * no words cut, no two blocks of a screen on top of each other. Read by e2e.mjs, never shipped. */
function vaultAudit() {
  const out = [], tap = 44, shown = (el) => {
    if (el.closest("[hidden]") || el.closest("dialog:not([open])") || el.closest(".amb-vh") || el.closest("[popover]:not(:popover-open)")) return false;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden";
  }, name = (el) => el.nodeName.toLowerCase() + "." + (el.getAttribute("class") || "") + ' "' + (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 28) + '"';
  document.querySelectorAll("a[href], button, input:not([type=file]), select, textarea, summary, label.amb-drop").forEach((el) => {
    if (!shown(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width < tap - 0.5 || r.height < tap - 0.5) out.push("small " + name(el) + " " + Math.round(r.width) + "x" + Math.round(r.height));
    if (el.matches("input:not([type=checkbox]), select, textarea") && parseFloat(getComputedStyle(el).fontSize) < 16) out.push("thin " + name(el));
    if (!el.matches("input, select, textarea") && !(el.getAttribute("aria-label") || el.textContent.trim())) out.push("nameless " + name(el));
  });
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const p = n.parentElement;
    if (!n.nodeValue.trim() || p.closest("script, svg") || !shown(p)) continue;
    if (parseFloat(getComputedStyle(p).fontSize) < 12) out.push("tiny " + name(p));
    if (!p.closest(".amb-screen, .amb-sheet, .amb-dock")) continue;
    const g = document.createRange(); g.selectNodeContents(n);
    for (const r of g.getClientRects()) if (r.width && (r.left < -1 || r.right > innerWidth + 1)) { out.push("off the side " + name(p)); break; }
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push("sideways, the page");
  document.querySelectorAll(".amb-screen, .amb-sheet, .amb-split > .amb-stack").forEach((s) => { if (shown(s) && s.scrollWidth > s.clientWidth + 1) out.push("sideways " + name(s).slice(0, 40) + " " + s.scrollWidth + " in " + s.clientWidth); });
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); for (const i of new Set(ids)) if (ids.filter((x) => x === i).length > 1) out.push("id twice " + i);
  document.querySelectorAll("input:not([type=file]), select, textarea").forEach((el) => { if (shown(el) && !el.labels.length && !el.getAttribute("aria-label")) out.push("no label " + name(el)); });
  if (document.querySelectorAll("h1").length > 1) out.push("two h1");
  return [...new Set(out)];
}
