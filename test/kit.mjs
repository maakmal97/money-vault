/* The Worker in the same runtime Cloudflare runs it in, with a stand-in for Access that signs the way Access does. */
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from "miniflare";
import { webcrypto as wc } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, extname } from "node:path";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const OWNER = "owner@example.com", AUD = "a".repeat(64), TEAM = "team", ISS = "https://team.cloudflareaccess.com";
const b64u = (b) => Buffer.from(b).toString("base64url");
export async function signer() {
  const pair = await wc.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await wc.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", use: "sig" };
  const token = async (over = {}, head = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const parts = [{ alg: "RS256", kid: "k1", typ: "JWT", ...head }, { iss: ISS, aud: [AUD], email: OWNER, iat: now, nbf: now, exp: now + 3600, ...over }].map((x) => b64u(JSON.stringify(x))).join(".");
    return parts + "." + b64u(await wc.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, Buffer.from(parts)));
  };
  return { jwk, token };
}
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };
export async function start(opts = {}) {
  const s = opts.signer || (await signer());
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: join(ROOT, "src/worker.js"), modulesRoot: join(ROOT, "src"), compatibilityDate: "2026-08-08", host: "127.0.0.1", port: opts.port || 0,
    d1Databases: ["DB"], r2Buckets: ["FILES", "SECOND"], /* a binding given as undefined is left out altogether: a secret never set */
    bindings: Object.fromEntries(Object.entries({ VAULT_TEAM: TEAM, VAULT_AUD: AUD, VAULT_OWNER: OWNER, ...(opts.bindings || {}) }).filter(([, v]) => v !== undefined)),
    /* any team's key address answers, the empty team's too, so that only the Worker's own check can refuse a pass made for no team */
    outboundService: (req) => (/^https:\/\/[a-z]*\.cloudflareaccess\.com\/cdn-cgi\/access\/certs$/.test(req.url) ? MfResponse.json({ keys: [s.jwk] }) : new MfResponse("no", { status: 404 })),
    serviceBindings: {
      ASSETS: (req) => {
        let p = new URL(req.url).pathname; if (p === "/") p = "/index.html";
        const f = join(ROOT, "public", p);
        return existsSync(f) && !p.includes("..") ? new MfResponse(readFileSync(f), { headers: { "content-type": TYPES[extname(f)] || "text/plain" } }) : new MfResponse("not found", { status: 404 });
      },
    },
  }));
  const db = await mf.getD1Database("DB");
  await migrate(db);
  return { mf, db, files: await mf.getR2Bucket("FILES"), second: await mf.getR2Bucket("SECOND"), signer: s, token: await s.token(), url: await mf.ready };
}
export async function migrate(db) {
  for (const f of readdirSync(join(ROOT, "migrations")).sort()) {
    for (const q of readFileSync(join(ROOT, "migrations", f), "utf8").replace(/^--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(q).run();
  }
}
/** Everything the tables and the store hold, gone: what a lost account looks like to a restore. */
export async function wipe(db) { for (const t of ["idx", "keys", "rec", "file", "guard"]) await db.prepare("DELETE FROM " + t).run(); }
/** Both buckets emptied as well: nothing at all is left. */
export async function wipeAll(w) { await wipe(w.db); for (const b of [w.files, w.second]) for (const o of (await b.list()).objects) await b.delete(o.key); }
