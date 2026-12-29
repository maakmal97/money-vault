/* What the browser runs share: the real Worker, this machine's Chromium (or Chrome where a runner has that), a phone or a desk, and the audit. */
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { start, ROOT } from "./kit.mjs";

/** One run with a store of its own. `mark` starts the names of its shots, so two runs at once keep apart. */
export async function open(mark) {
  const LOCAL = "/opt/pw-browsers/chromium", SHOTS = join(ROOT, "test/shots");
  mkdirSync(SHOTS, { recursive: true });
  for (const f of readdirSync(SHOTS)) if (mark ? f.startsWith(mark) : !/^(pdf|pack)-/.test(f)) rmSync(join(SHOTS, f));
  const AUDIT = readFileSync(join(ROOT, "test/audit.js"), "utf8");
  let bad = 0, good = 0;
  const ok = (what, pass, more = "") => { if (pass) good++; else { bad++; console.log("  no    " + what + (more ? ": " + more : "")); } };
  const w = await start(), U = "http://localhost:" + w.url.port;
  const b = await chromium.launch(existsSync(LOCAL) ? { executablePath: LOCAL } : { channel: "chrome" });
  const noise = [];

  async function device(size, opts = {}) {
    const c = await b.newContext({ viewport: size, deviceScaleFactor: 1, hasTouch: size.width < 700, isMobile: size.width < 700, acceptDownloads: true, ...opts });
    await c.addCookies([{ name: "CF_Authorization", value: opts.token || w.token, url: U, httpOnly: true, sameSite: "Lax" }]);
    const p = await c.newPage();
    /* SLOW=4 holds the page to a quarter of this machine, which is where a check that does not wait shows itself */
    if (process.env.SLOW) await (await c.newCDPSession(p)).send("Emulation.setCPUThrottlingRate", { rate: +process.env.SLOW });
    p.on("pageerror", (e) => noise.push("error: " + e.message));
    p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/status of (401|409)|ERR_FAILED/.test(m.text())) noise.push(m.type() + ": " + m.text()); });
    p.setDefaultTimeout(process.env.CI || process.env.SLOW ? 30000 : 8000);
    return { c, p };
  }
  const shot = (p, name) => p.screenshot({ path: join(SHOTS, mark + name + ".png") });
  async function floors(p, name) {
    const r = await p.evaluate(AUDIT + "\nvaultAudit()");
    ok(name + ": nothing small, thin, cut or sideways", !r.length, r.join(" | "));
  }
  const tab = async (p, t) => { await p.locator(".amb-tab", { hasText: t }).click(); await p.locator("#top", { hasText: new RegExp("^" + t + "$") }).waitFor(); };
  const field = (p, label) => p.locator("dialog .amb-field:visible", { has: p.locator(".amb-field__label", { hasText: label }) }).locator("input, select, textarea").first();
  const save = async (p, label = "Save") => { await p.locator("dialog button[type=submit]", { hasText: label }).click(); await p.locator("dialog[open]").waitFor({ state: "detached" }).catch(async () => { throw new Error("the form stayed: " + (await p.locator("dialog .amb-field__error:visible").allTextContents()).join(" | ")); }); };
  /** The end of a run: `more` are the things waited for that came. */
  const tally = async (more = 0) => {
    ok("no fault, and nothing the policy refused", !noise.length, [...new Set(noise)].join(" | "));
    await b.close(); await w.mf.dispose();
    console.log(bad ? bad + " of " + (bad + good + more) + " checks failed" : "  ok    " + (good + more) + " checks in the browser, shots in test/shots");
    process.exit(bad ? 1 : 0);
  };
  return { w, U, b, ok, tally, device, shot, floors, tab, field, save, noise };
}
