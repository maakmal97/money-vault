/* The vault in WebKit, the engine under Safari and under every browser on an iPhone, against the real Worker: made, a PDF read, locked, opened,
 * backed up, everything lost, brought back. It speaks WebDriver itself, so it runs WebKitGTK on Linux (apt: webkit2gtk-driver, xvfb) and Safari
 * on a Mac (DRIVER=safaridriver). No driver of either lets a test press Face ID, so a passkey is not tried here. Every name is invented. */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { start, wipeAll, ROOT } from "./kit.mjs";
const safari = /safari/.test(process.env.DRIVER || ""), PORT = 4460, AT = "http://127.0.0.1:" + PORT, SHOTS = join(ROOT, "test/shots"), BIN = "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser";
mkdirSync(SHOTS, { recursive: true });
if (!safari && !existsSync("/usr/bin/WebKitWebDriver")) { console.log("  no    no WebKit here: apt-get install webkit2gtk-driver xvfb"); process.exit(1); }
const w = await start(), U = "http://localhost:" + w.url.port;
const run = safari ? spawn("safaridriver", ["--port", String(PORT)], { stdio: "ignore" }) : spawn("xvfb-run", ["-a", "-s", "-screen 0 800x1000x24", "WebKitWebDriver", "--port=" + PORT], { stdio: "ignore", detached: true, env: { ...process.env, WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: "1", WEBKIT_DISABLE_COMPOSITING_MODE: "1", LIBGL_ALWAYS_SOFTWARE: "1" } });
let id = "", bad = 0, good = 0;
const wait = (n) => new Promise((r) => setTimeout(r, n));
const ask = async (method, path, body) => { const r = await fetch(AT + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) }), j = await r.json(); if (j.value && j.value.error) throw new Error(j.value.error + ": " + j.value.message); return j.value; };
const on = (method, path, body) => ask(method, "/session/" + id + path, body), js = (script, ...args) => on("POST", "/execute/sync", { script, args });
const until = async (what, script, ...args) => { for (let i = 0; i < 200; i++) { const v = await js(script, ...args); if (v) { good++; return v; } await wait(100); } throw new Error("never came: " + what + "\n" + (await js("return document.body.innerText.slice(0, 900)"))); };
const ok = (what, pass, more = "") => { if (pass) good++; else { bad++; console.log("  no    " + what + ": " + more); } };
const SEEN = "const f = (r) => [...r.querySelectorAll('*')].filter((e) => e.getClientRects().length && !e.closest('[hidden]'));";
const see = (t) => until(t, SEEN + "return (document.querySelector('dialog[open]') || document.body).innerText.replace(/\\s+/g, ' ').includes(arguments[0])", t);
const press = (t) => until("the button " + t, SEEN + "const root = document.querySelector('dialog[open]') || document, b = f(root).filter((e) => e.matches('a, button, .amb-setting') && ((e.getAttribute('aria-label') || '') === arguments[0] || e.textContent.trim().startsWith(arguments[0])))[0]; if (!b) return false; b.click(); return true", t);
const type = (label, t) => until("the field " + label, SEEN + "const root = document.querySelector('dialog[open]') || document, b = f(root).filter((e) => e.matches('.amb-field') && e.querySelector('.amb-field__label').textContent.startsWith(arguments[0]))[0]; if (!b) return false; const i = b.querySelector('input, select, textarea'); if (i.nodeName === 'SELECT') i.value = [...i.options].find((o) => o.textContent === arguments[1]).value; else i.value = arguments[1]; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true", label, t);
const give = (name, mime, buffer) => js("const b = Uint8Array.from(atob(arguments[2]), (c) => c.charCodeAt(0)), d = new DataTransfer(); d.items.add(new File([b], arguments[0], { type: arguments[1] })); const i = (document.querySelector('dialog[open]') || document).querySelector('input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true", name, mime, buffer.toString("base64"));
const plate = async () => (await js("return [...document.querySelectorAll('.amb-plate__value')].map((e) => e.textContent.trim())"));
const shot = async (n) => writeFileSync(join(SHOTS, (safari ? "safari-" : "webkit-") + n + ".png"), Buffer.from(await on("GET", "/screenshot"), "base64"));
const enter = async (ws) => { await type("Your six words", ws); await press("Unlock"); await see("Accounts"); };
try {
  for (let i = 0; ; i++) { try { await fetch(AT + "/status"); break; } catch (e) { if (i > 100) throw new Error("the driver never started"); await wait(100); } }
  const s = await ask("POST", "/session", { capabilities: { alwaysMatch: safari ? { browserName: "safari" } : { "webkitgtk:browserOptions": { binary: BIN, args: ["--automation"] } } } }); id = s.sessionId;
  await on("POST", "/timeouts", { script: 60000, pageLoad: 30000 });
  await on("POST", "/url", { url: U + "/" }); ok("no pass, no page", !(await js("return !!document.getElementById('shell')")));
  await js("document.cookie = 'CF_Authorization=' + arguments[0] + '; path=/'; return 1", w.token); await on("POST", "/url", { url: U + "/" });
  console.log("  " + (await js("return navigator.userAgent"))); ok("a safe place for the seals", await js("return isSecureContext && !!crypto.subtle"));
  await js("self.__bad = []; addEventListener('error', (e) => __bad.push(e.message)); addEventListener('unhandledrejection', (e) => __bad.push(String(e.reason))); document.addEventListener('securitypolicyviolation', (e) => /* Safari 27 draws the inside of its own select with an inline style, and refuses itself */ (e.violatedDirective === 'style-src-attr' && e.target && e.target.nodeName === 'SELECT') || __bad.push([e.violatedDirective, e.blockedURI, e.sourceFile, e.lineNumber, e.sample, e.target && e.target.outerHTML && e.target.outerHTML.slice(0, 160)].join(' '))); return 1");
  await press("Begin"); await see("Your six words"); const words = (await plate()).join(" "); await press("I have written them down"); await type("Type the six words back", words); await press("They match");
  await see("Your paper key"); const paper = (await plate()).join(" "); await press("I have written it down"); await type("Type the last two groups", paper.split(" ").slice(12).join(" ")); await press("It matches");
  await until("the vault made", "return document.body.innerText.includes('The vault is made') || !document.getElementById('dock').hidden"); if (await js("return document.getElementById('dock').hidden")) await press("Not now");
  await press("Add an account"); await type("Name", "Quokka Current"); await type("Account number", "5123 0098 4471"); await press("Save"); await see("Give it the balance it has today."); await shot("account");
  /* a PDF, read by the carried reader under the page's own policy */
  await press("Add a statement"); await give("columns.pdf", "application/pdf", readFileSync(join(ROOT, "test/fixtures/pdf/columns.pdf"))); await see("53 lines read."); await see("It adds up."); await shot("pdf"); await press("I have held these against the PDF"); await press("Save"); await see("HOME LOAN INSTALMENT"); await see("KB");
  await press("Edit"); await press("Read the PDF kept with it"); await see("53 lines read."); await press("Close"); await press("Throw it away");
  await js("location.hash = '#/cards'; return 1"); await press("Add a card"); await type("Name", "Wombat Card"); await type("Card number", "5555 5555 5555 4444"); await press("Save"); await see("No figure"); await press("Add a statement"); await give("card.pdf", "application/pdf", readFileSync(join(ROOT, "test/fixtures/pdf/card.pdf"))); await see("5 lines read."); await see("It adds up."); await press("Close"); await press("Throw it away");
  await js("location.hash = '#/analysis'; return 1"); await see("Net worth"); await shot("analysis"); await js("location.hash = '#/accounts'; return 1");
  await press("Lock the vault"); await see("Vault locked"); ok("nothing it held is left in the page", !/Quokka|Wombat|4471/.test(await js("return document.documentElement.outerHTML"))); await shot("locked"); await enter(words);
  /* a full backup caught on its way out, everything lost, and brought back */
  await js("const make = URL.createObjectURL.bind(URL); URL.createObjectURL = (f) => { self.__blob = f; return make(f); }; Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }); HTMLAnchorElement.prototype.click = function () { self.__went = this.download; }; location.hash = '#/settings'; return 1");
  await press("Save a full backup now"); await press("Save or share"); await until("the backup", "if (!self.__blob) return false; if (!self.__b64) { self.__b64 = 'x'; const r = new FileReader(); r.onload = () => (self.__b64 = r.result.split(',')[1]); r.readAsDataURL(self.__blob); } return self.__b64.length > 1000");
  const copy = Buffer.from(await js("return self.__b64"), "base64"); ok("sealed", !/Quokka|%PDF/.test(copy.toString("latin1")) && copy.subarray(0, 4).toString() === "QVB1"); ok("nothing failed or was refused", !(await js("return self.__bad.length")), await js("return self.__bad.join()"));
  await wipeAll(w); await on("POST", "/url", { url: U + "/?again" }); await press("I have a copy"); await see("Choose a saved copy"); await give("b.vault", "application/octet-stream", copy); await see("records and 1 file"); await type("Your six words", words); await press("Bring it back"); await see("The vault is back"); await shot("back"); await press("Go on"); await see("Quokka Current");
  ok("its file is back", (await w.files.list({ prefix: "f/" })).objects.length === 1);
} catch (e) { bad++; console.log("  no    " + e.message); try { await shot("stopped"); } catch (x) { /* no page */ } }
try { if (id) await ask("DELETE", "/session/" + id); } catch (e) { /* gone */ }
try { if (safari) run.kill(); else process.kill(-run.pid); } catch (e) { /* gone */ }
await w.mf.dispose();
console.log(bad ? bad + " failed" : "  ok    " + good + " checks in " + (safari ? "Safari" : "WebKit"));
process.exit(bad ? 1 : 0);
