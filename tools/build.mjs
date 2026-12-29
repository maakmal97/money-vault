#!/usr/bin/env node
/* build.mjs: src/app to public/, which is committed, so what is reviewed is what ships.
 *
 *   node tools/build.mjs           write public/
 *   node tools/build.mjs --check   write nothing; fail where public/ is not what src/ makes
 *
 * It refuses to build what the page's policy would refuse to load or this repo's rules forbid: a drifted Ambient, anything inline,
 * anything from another origin, a colour or a font of the app's own, an em or en dash, markup made from a string. */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drift, BEGIN, END } from "./designsync.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), APP = join(ROOT, "src/app"), OUT = join(ROOT, "public");
const read = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
export const CARRIED = ["ambient.css", "ambient.js", "icons.svg"];
/* Mozilla's PDF reader, as npm gives it and package-lock.json holds it to: never edited, never in src/. The older-browser build, since a
 * phone may be some years behind. */
export const ENGINE = { "pdfengine.js": "pdf.min.mjs", "pdfworker.js": "pdf.worker.min.mjs" };
export const VERSION = JSON.parse(read(join(ROOT, "package.json"))).version;

/* a colour by its name, as a value: after a colon, and never part of a token's or a class's name. currentColor and transparent are no colour of the app's own */
const NAMED = /:[^;{}]*(?<![-\w.#])(black|white|silver|gr[ae]y|red|maroon|orange|yellow|gold|olive|lime|green|teal|aqua|cyan|blue|navy|purple|fuchsia|magenta|pink|brown)(?![-\w(])/i;
/** What is wrong with the app's own files, in words; nothing where they may ship. */
export function faults(files) {
  const bad = [];
  for (const [name, t] of Object.entries(files)) {
    if (CARRIED.includes(name)) continue;
    const own = name === "app.css" ? t.slice(0, t.indexOf(BEGIN)) + t.slice(t.indexOf(END)) : t;
    if (/[\u2013\u2014]/.test(t)) bad.push(name + ": an em or en dash");
    /* an address may leave its scheme out ("//host.tld/x"): the second pattern reads that one, which no word boundary stands before */
    const far = own.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, "");
    if (/\b(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(far) || /(^|[^:\w\/\\])\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\b/im.test(far)) bad.push(name + ": another origin");
    if (name.endsWith(".js") && /\.(inner|outer)HTML|insertAdjacentHTML|document\.write|\beval\(|new Function|DOMParser|\.style\b|setAttribute\("style"|\bimport\((?!"\.\/(pdfengine|pdfworker)\.js"\))/.test(t)) bad.push(name + ": markup, code or a style made from a string");
    if (name.endsWith(".js") && (name === "store.js" ? /localStorage(\[|\.(?!(get|set|remove)Item\(SEEN\b))/ : /localStorage/).test(t)) bad.push(name + ": localStorage is store.js's alone, for the number of the newest index seen");
    if (name.endsWith(".js") && /sessionStorage/.test(name === "app.js" ? t.replace(/sessionStorage\.(get|set)Item\("qv:build"/g, "") : t)) bad.push(name + ": sessionStorage is app.js's alone, for the build it last saw");
    if (name.endsWith(".js") && /indexedDB|caches\.|serviceWorker|document\.cookie/.test(t)) bad.push(name + ": something kept on the device");
    if (name.endsWith(".css") && (/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch|oklab|color|color-mix|light-dark)\(|@import|url\(|@font-face|font-family/i.test(own) || NAMED.test(own.replace(/\/\*[\s\S]*?\*\//g, "")))) bad.push(name + ": a colour, a face or a file of the app's own");
    if (name.endsWith(".html") && (/<style|\sstyle=|\son[a-z]+=/i.test(t) || /<script(?![^>]*\ssrc=)/i.test(t))) bad.push(name + ": something inline");
  }
  return bad;
}
export function source() {
  return Object.fromEntries(readdirSync(APP).filter((f) => /\.(js|css|html|svg|webmanifest)$/.test(f)).sort().map((f) => [f, read(join(APP, f))]));
}
export function make() {
  const files = source(), d = drift(), bad = faults(files).concat(d && d.length ? ["Ambient has drifted from its lock: " + [].concat(d).join(", ")] : []);
  if (bad.length) { console.error(bad.map((b) => "  no    " + b).join("\n")); process.exit(1); }
  const out = {}, png = Object.fromEntries(readdirSync(APP).filter((f) => f.endsWith(".png")).map((f) => [f, readFileSync(join(APP, f))]));
  const sprite = files["icons.svg"].trim();
  for (const [f, t] of Object.entries(files)) if (f !== "icons.svg") out[f] = t;
  const put = (from, to) => { if (out["index.html"].split(from).length !== 2) throw new Error("index.html: " + from); out["index.html"] = out["index.html"].replace(from, () => to); };
  put("<!-- sprite -->", sprite);
  put('data-amb-version="v0.0.0"', 'data-amb-version="v' + VERSION + '"');
  const eng = Object.fromEntries(Object.entries(ENGINE).map(([f, from]) => [f, readFileSync(join(ROOT, "node_modules/pdfjs-dist/legacy/build", from))]));
  const id = createHash("sha256");
  for (const f of Object.keys(out).sort()) id.update(f + "\0" + out[f] + "\0");
  for (const f of Object.keys(png).sort()) id.update(f).update(png[f]);
  for (const f of Object.keys(eng).sort()) id.update(f).update(eng[f]);
  const rev = id.digest("hex").slice(0, 12);
  put('<meta name="build" content="">', '<meta name="build" content="' + rev + '">');
  /* every file the page loads is named with the build it is of. A phone that brings a tab back may fetch the page and take its files
   * from memory: without this it ran the old code under the new number */
  out["index.html"] = out["index.html"].replace(/((?:src|href)="\.\/[a-z0-9.-]+)"/g, '$1?v=' + rev + '"');
  for (const f of Object.keys(out)) if (f.endsWith(".js") && f !== "ambient.js") out[f] = out[f].replace(/(\b(?:from |import\()"\.\/[a-z]+\.js)"/g, '$1?v=' + rev + '"');
  const left = unnamed(out);
  if (left.length) { console.error(left.map((b) => "  no    " + b).join("\n")); process.exit(1); }
  out["rev.json"] = JSON.stringify({ id: rev, version: VERSION }) + "\n";
  return { ...out, ...eng, ...png };
}
/** What the page would load with no build in its name: an import or a file the two patterns in make() did not know (a figure or a dash in a
 *  file's name, a single quote, an import of no names). Left so, a tab brought back would run the old file under the new number. */
export function unnamed(out) {
  const bad = [];
  for (const [f, t] of Object.entries(out)) {
    if (typeof t !== "string") continue;
    if (f.endsWith(".js") && f !== "ambient.js" && /(?:\bfrom\s*|\bimport\s*\(?\s*)["']\.{1,2}\/[^"'?]+["']/.test(t)) bad.push(f + ": an import not named with its build. Name the file in small letters only, and import it in double quotes");
    if (f === "index.html" && /(?:src|href)="(?!#)[^"?]*"/.test(t)) bad.push(f + ": a file not named with its build. Write it as ./name in small letters");
  }
  return bad;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = make(), same = (f) => existsSync(join(OUT, f)) && Buffer.compare(readFileSync(join(OUT, f)), Buffer.from(want[f])) === 0;
  if (process.argv.includes("--check")) {
    const off = Object.keys(want).filter((f) => !same(f)).concat(existsSync(OUT) ? readdirSync(OUT).filter((f) => !(f in want)) : []);
    if (off.length) { console.error("  no    public/ is not what src/ makes: " + off.join(", ") + ". Run npm run build."); process.exit(1); }
    console.log("  ok    public/ is what src/ makes, v" + VERSION);
  } else {
    rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT);
    for (const [f, t] of Object.entries(want)) writeFileSync(join(OUT, f), t);
    console.log("  ok    built v" + VERSION + ", " + Object.keys(want).length + " files");
  }
}
