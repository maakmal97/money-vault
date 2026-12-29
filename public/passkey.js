/* passkey.js: a passkey as a way in. It is asked for its PRF: a secret only that passkey can give, only after the face, finger or
 * code. The secret opens the vault key's wrap; no signature is checked, because nothing here rests on one.
 *
 * A password manager that gives no PRF may still be used, where he says so: the secret is then the passkey's user id, 64 random bytes
 * that only it holds and gives back after the same face or finger. It is sent nowhere. Such a way in is marked by: "id". */
import { random, b64e, b64d } from "./crypto.js?v=be1ecb2d3b59";

const url = (u8) => b64e(new Uint8Array(u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const from = (s) => b64d(s.replace(/-/g, "+").replace(/_/g, "/"));
export const can = () => !!(self.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
export function deviceName() {
  const u = navigator.userAgent;
  return /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? "iPad" : /Android/.test(u) ? "Android" : /Macintosh/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : "This device";
}
/** What this device asks for, and the keeper that is known to give a vault its secret there: not every password manager does. */
const kind = () => (/iPhone|iPad|Mac/.test(deviceName()) ? 0 : deviceName() === "Android" ? 1 : 2);
export const gesture = () => ["Face ID", "your fingerprint or face", "the passkey"][kind()];
export const keeper = () => ["Apple Passwords", "Google Password Manager", "Google Password Manager"][kind()];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
async function ask(creds) {
  const own = creds.filter((c) => c.by !== "id");
  const got = await navigator.credentials.get({ publicKey: { challenge: random(32), rpId: location.hostname, userVerification: "required", timeout: 120000,
    allowCredentials: creds.map((c) => ({ type: "public-key", id: from(c.cred) })), ...(own.length ? { extensions: { prf: { evalByCredential: Object.fromEntries(own.map((c) => [c.cred, { first: b64d(c.salt) }])) } } } : {}) } });
  const r = got.getClientExtensionResults().prf, id = got.response.userHandle;
  return { cred: url(got.rawId), id: id ? new Uint8Array(id) : null, secret: r && r.results && r.results.first ? new Uint8Array(r.results.first) : null };
}
/** A new passkey on this device: {secret, more: {cred, salt, label}, id}. `secret` is null where none came with the making, whatever was said of it:
 *  some keepers give it only when the passkey is used, so the page asks once more, on a tap of its own (Safari allows one a tap). */
export async function make(label, have) {
  const salt = random(32), id = random(64);
  const c = await navigator.credentials.create({ publicKey: { challenge: random(32), rp: { id: location.hostname, name: "Money Vault" }, user: { id, name: "Money Vault, " + label, displayName: "Money Vault" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], timeout: 120000, authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
    excludeCredentials: have.map((x) => ({ type: "public-key", id: from(x.cred) })), extensions: { prf: { eval: { first: salt } } } } });
  const r = c.getClientExtensionResults().prf, more = { cred: url(c.rawId), salt: b64e(salt), label };
  if (r && r.results && r.results.first) return { secret: new Uint8Array(r.results.first), more, id };
  return { secret: null, more, id };
}
/** Asked again: {secret}, or {secret, by: "id"} where all it gives back is the id it was made with. */
export async function secretOf({ more, id }) {
  const got = await ask([more]);
  if (!got.secret && got.id && same(got.id, id)) return { secret: got.id, by: "id" };
  if (!got.secret) throw Object.assign(new Error("prf"), { name: "prf" });
  return { secret: got.secret };
}
/** The secret of whichever of these passkeys answers: {id, secret}. */
export async function use(ways) {
  const got = await ask(ways), w = ways.find((x) => x.cred === got.cred), secret = w && w.by === "id" ? got.id : got.secret;
  if (!w || !secret) throw Object.assign(new Error("prf"), { name: "prf" });
  return { id: w.id, secret };
}
export const said = (e) => (e && e.name === "prf" ? "The app that saved this passkey cannot open a vault with it, so delete it from that app. Then try again and save it in " + keeper() + "." : e && e.name === "InvalidStateError" ? "This device already has a passkey for the vault." : e && e.name === "NotAllowedError" ? "It was not finished. Try again, or use your words." : "The passkey did not work here. Use your words.");
