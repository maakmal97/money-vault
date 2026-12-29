/* pdf.js: a PDF opened on this device, down to its words and where each one stands. What they mean is layout.js's.
 *
 * The reading is Mozilla's own library, carried whole from npm (pdfengine.js and pdfworker.js, put in public/ by the build) and
 * fetched only when a PDF is chosen. It runs in this page: the policy allows no worker made from a string, no eval and no address but
 * this one, so nothing in a hostile file can run or be sent. No password and no word of the file is kept. */
let engine = null;
const load = () => (engine = engine || (async () => { await import("./pdfworker.js?v=6e683a281572"); return import("./pdfengine.js?v=6e683a281572"); })().catch((e) => { engine = null; throw e; }));
const PAGES = 80;
export class Unread extends Error { constructor(why) { super(why); this.why = why; } }

/** The words of an item, each with its left and right edge. A run of spaces inside it keeps its width: some banks print a table that way. */
export function split(str, x, w) {
  const out = [], each = w / Math.max(1, str.length);
  for (const m of str.matchAll(/\S+/g)) out.push({ t: m[0], x0: x + m.index * each, x1: x + (m.index + m[0].length) * each, apart: m.index > 0 });
  return out;
}
/** {pages: [[{t, x0, x1, y, h, apart}]]}, y from the top. Throws Unread: "password" where it wants one, "wrong" where that was not it, "offline",
 *  "damaged", "long" or "blank" (a scan: a picture of a page has no words in it). */
export async function wordsOf(bytes, password) {
  let lib, doc = null, task = null;
  try { lib = await load(); } catch (e) { throw new Unread("offline"); }
  try {
    task = lib.getDocument({ data: bytes.slice(), password, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, useWasm: false, enableXfa: false, isEvalSupported: false, verbosity: 0 });
    doc = await task.promise;
    if (doc.numPages > PAGES) throw new Unread("long");
    const pages = []; let some = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), view = page.getViewport({ scale: 1 }).transform, words = [];
      for (const it of (await page.getTextContent({ disableNormalization: false })).items) {
        if (!it.str || !it.str.trim()) continue;
        const m = lib.Util.transform(view, it.transform), h = Math.hypot(m[2], m[3]) || 1;
        if (Math.abs(m[1]) > Math.abs(m[0]) * 0.2 || m[0] <= 0) continue;      /* on its side, up a margin: no line of a statement */
        for (const w of split(it.str, m[4], it.width)) words.push({ ...w, y: m[5], h });
      }
      some += words.length; pages.push(words); page.cleanup();
    }
    if (some < 8) throw new Unread("blank");
    return { pages };
  } catch (e) {
    if (e instanceof Unread) throw e;
    if (e && e.name === "PasswordException") throw new Unread(password ? "wrong" : "password");
    throw new Unread("damaged");
  } finally { try { if (task) await task.destroy(); } catch (e) { /* it was never whole */ } }
}
