/* The rules a change must not break without saying so. */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./kit.mjs";
import { faults, source, make, unnamed, CARRIED, ENGINE } from "../tools/build.mjs";
import { SECURITY } from "../src/worker.js";

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const config = () => JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));

test("the app's own files break no rule, and each rule is seen to bite", () => {
  assert.deepEqual(faults(source()), []);
  const bite = { "a.js": ["x.innerHTML = y", "el.style.color = c", "localStorage.setItem(a, b)", "indexedDB.open(a)", "document.cookie", "eval(x)", 'import("./other.js")', "import(x)", 'fetch("https://example.com")', "// a \u2014 b",
      "el.outerHTML = y", "el.insertAdjacentHTML(a, b)", "document.write(s)", "new Function(s)", "new DOMParser()", 'el.setAttribute("style", s)', "caches.open(a)", "navigator.serviceWorker.register(a)", "sessionStorage.setItem(a, b)", 'fetch("//example.com/x")'],
    "app.js": ['sessionStorage.setItem("figure", x)'], "store.js": ['localStorage.setItem("figure", x)', 'localStorage["figure"] = x'],
    "a.css": [".a { color: #fff; }", ".a { background: url(x.png); }", "@import 'x';", ".a { font-family: Foo; }", ".a { color: rgb(1 2 3); }", ".a { color: hsl(1 2% 3%); }", ".a { color: oklch(1 0 0); }", ".a { color: hwb(1 2% 3%); }", ".a { color: lab(50% 40 59); }",
      ".a { color: color-mix(in srgb, var(--amb-ink), transparent); }", ".a { color: red; }", ".a { background: white; }", "@font-face { src: local(x); }"],
    "a.html": ["<p style=\"x\">", "<script>x</script>", "<a onclick=\"x\">", "<style>a{}</style>", '<script src="//example.com/x.js"></script>'] };
  for (const [f, all] of Object.entries(bite)) for (const t of all) assert.equal(faults({ [f]: t }).length, 1, f + ": " + t);
  /* and what a refusal must leave alone: a token or a class named after a colour, a note, and the one thing the tab remembers */
  const pass = { "a.js": ["x = 1; // see store.js for why", "// a note. Another"], "app.js": ['if (sessionStorage.getItem("qv:build") === id) return false; sessionStorage.setItem("qv:build", id);'],
    "a.css": [".a { color: var(--amb-ink); border-color: var(--amb-red); }", ".a { color: currentColor; background: transparent; white-space: nowrap; }", ".a:hover .gold { margin: 0; }", "/* a note: its white ground */ .a { margin: 0; }"] };
  for (const [f, all] of Object.entries(pass)) for (const t of all) assert.deepEqual(faults({ [f]: t }), [], f + ": " + t);
});
test("every file the page loads is named with its build, and one the build does not know how to name stops it", () => {
  const built = make(); assert.deepEqual(unnamed(built), []);
  assert.ok(/from "\.\/store\.js\?v=[0-9a-f]{12}"/.test(built["app.js"]) && /import\("\.\/pdfengine\.js\?v=[0-9a-f]{12}"\)/.test(built["pdf.js"]), "an import carries its build");
  for (const t of ['import { a } from "./stmt2.js";', 'import { a } from "./pay-sheet.js";', 'import "./side.js";', "import { a } from './single.js';", 'const e = await import("./pdfengine.js");']) assert.equal(unnamed({ "a.js": t }).length, 1, t);
  for (const t of ['<link rel="stylesheet" href="app.css">', '<script src="./App.js"></script>']) assert.equal(unnamed({ "index.html": t }).length, 1, t);
  assert.deepEqual(unnamed({ "a.js": 'import { a } from "./ok.js?v=abc"; const e = await import("./pdfengine.js?v=abc");', "index.html": '<script src="./app.js?v=abc"></script><a href="#top">', "pdfengine.js": Buffer.from('import "./x.js"') }), []);
});
test("the Worker never sees a way in: it takes no passphrase, key or readable figure", () => {
  const w = read("src/worker.js");
  assert.ok(!/deriveKey|deriveBits|\bdecrypt\(|\bencrypt\(|importKey\("raw"/.test(w));
  /* read to the end of the line: the one log on a request's path closes a bracket before its last word, and a pattern that stopped there saw nothing after it */
  const LOGGED = /console\.(log|error|warn)\(.*(body|request|keys|email)/;
  assert.ok(!LOGGED.test(w), "nothing of a request is logged");
  for (const t of ['console.error("api", body);', 'console.error("api", url.pathname.split("/")[2], JSON.stringify(body));', 'console.log("who", me.email)']) assert.ok(LOGGED.test(t), "the pattern is seen to bite: " + t);
  assert.equal((w.match(/console\./g) || []).length, 2, "the Worker logs in two places, a failed request's route and the night's counts: a third is read before it stands");
});
test("the address, the pass and the preview are as they must be", () => {
  const c = config();
  assert.equal(c.name, "x87b01wgr8e4", "a passkey belongs to its address: this name never changes");
  assert.equal(c.preview_urls, false); assert.equal(c.assets.run_worker_first, true);
  const SECRETS = ["VAULT_TEAM", "VAULT_AUD", "VAULT_OWNER"];
  assert.deepEqual(c.secrets.required, SECRETS, "a deploy stops where one is not set");
  assert.equal(c.vars, undefined, "who may come in is never written in a file of a public repository");
  for (const k of SECRETS) assert.ok(read("src/worker.js").includes("env." + k), "the Worker reads " + k);
  assert.equal(c.triggers.crons.length, 1);
  const names = c.r2_buckets.map((b) => b.bucket_name); assert.deepEqual(c.r2_buckets.map((b) => b.binding), ["FILES", "SECOND"]); assert.equal(new Set(names).size, 2, "a second copy in the same bucket is no second copy");
});
test("one name and one icon everywhere: the page, the home screen and the tab", () => {
  const html = read("src/app/index.html"), m = JSON.parse(read("src/app/manifest.webmanifest")), app = read("src/app/app.js"), NAME = "Money Vault";
  assert.deepEqual([m.name, m.short_name, html.match(/<title>([^<]*)</)[1], html.match(/apple-mobile-web-app-title" content="([^"]*)"/)[1]], [NAME, NAME, NAME, NAME]);
  assert.deepEqual([...app.matchAll(/document\.title = ([^;]+);/g)].map((x) => x[1]), ['p.title + ", Money Vault"', '"Money Vault"', '"Money Vault"']);
  /* a PNG's size and its kind stand in its head: 2 is colour with nothing clear, as a home screen wants, and 6 has the tab's clear corners */
  const png = (f) => { const b = readFileSync(join(ROOT, "src/app", f)); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
  for (const i of m.icons) { const n = parseInt(i.sizes, 10); assert.deepEqual(png(i.src), [n, n, 2], i.src); }
  assert.deepEqual(png(html.match(/rel="apple-touch-icon" href="\.\/([^"]+)"/)[1]), [180, 180, 2]); assert.deepEqual(png(html.match(/rel="icon" href="\.\/([^"]+)"/)[1]), [64, 64, 6]);
});
test("no CVV or PIN has a field to be typed into", () => {
  /* a field is known by its name or by its label, in either quote, and by a name that ends in the word */
  const FIELD = /(name|label):\s*["'][^"']*\b(cvv|cvc|csc|pin|security code)\b[^"']*["']|name:\s*["'][a-z]*(Cvv|Cvc|Csc|Pin)["']|autocomplete:\s*["']cc-csc/i;
  for (const [f, t] of Object.entries(source())) if (!CARRIED.includes(f)) assert.ok(!FIELD.test(t), f);
  for (const t of ['{ name: "cvv" }', "{ name: 'cvv' }", '{ name: "security", label: "Security code (CVV)", type: "digits" }', '{ name: "csc", label: "CVC" }', '{ name: "atmPin", label: "PIN" }', '{ autocomplete: "cc-csc" }']) assert.ok(FIELD.test(t), "the pattern is seen to bite: " + t);
  for (const t of ['{ name: "number", label: "Card number", type: "digits" }', '{ name: "opening", label: "Opening balance" }']) assert.ok(!FIELD.test(t), "a field that is neither: " + t);
});
test("no file holds an em or en dash, and none holds a card number but the test ones", () => {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => f && !/\.(png|lock)$|package-lock|ambient\.(css|js)$|public\/pdf(engine|worker)\.js$|\.pdf$/.test(f));
  assert.ok(files.length > 30);
  const luhn = (n) => [...n].reverse().reduce((s, c, i) => { let d = +c; if (i % 2 && (d *= 2) > 9) d -= 9; return s + d; }, 0) % 10 === 0;
  for (const f of files) {
    const t = read(f);
    assert.ok(!/[\u2013\u2014]/.test(t), f + " holds a dash");
    for (const m of t.match(/\b[3-6]\d{3}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g) || []) { const n = m.replace(/\D/g, ""); assert.ok(!luhn(n) || /^(4111|4242|5555|4012|3782)/.test(n), f + " holds what looks like a real card number"); }
  }
});
test("the PDF reader is npm's own, to the byte, fetched only when a PDF is, and given no way to make code or leave this address", () => {
  const lock = JSON.parse(read("package-lock.json")).packages["node_modules/pdfjs-dist"], html = read("public/index.html"), pdf = read("src/app/pdf.js");
  assert.equal(JSON.parse(read("package.json")).devDependencies["pdfjs-dist"], lock.version); assert.match(lock.integrity, /^sha512-/);
  for (const [f, from] of Object.entries(ENGINE)) assert.ok(readFileSync(join(ROOT, "public", f)).equals(readFileSync(join(ROOT, "node_modules/pdfjs-dist/legacy/build", from))), f);
  assert.ok(!/pdf(engine|worker)/.test(html)); assert.match(pdf, /isEvalSupported: false/); assert.ok(!/console\.|localStorage/.test(pdf + read("src/app/layout.js") + read("src/app/statement.js")));
  const p = SECURITY["content-security-policy"]; assert.ok(p.includes("script-src 'self';") && p.includes("connect-src 'self';") && !/unsafe|wasm|worker-src|blob:/.test(p));
});
