/* backup.js: the one file a whole vault goes into: the sealed copy of its records, then each statement's file as it is stored, sealed.
 * Nothing is opened to make it and nothing in it is new: it is the store's own ciphertext, laid end to end.
 *
 *   "QVB1", the length of the head (4 bytes, big end first), the head as JSON {app, kind, v, copy: bytes, files: [[id, bytes]]}, the copy, the files
 *
 * It says how long each part is, so one that was cut short on its way is known before anything is made of it. */
const MAGIC = "QVB1", te = new TextEncoder(), td = new TextDecoder("utf-8", { fatal: true }), ID = /^[0-9a-f]{32}$/;
/** `files` is [[id, sealed bytes]]. The parts are handed over as they are, so a phone need not hold it all twice. */
export function pack(copy, files) {
  const body = te.encode(copy), head = te.encode(JSON.stringify({ app: "qr-vault", kind: "backup", v: 1, copy: body.length, files: files.map(([id, b]) => [id, b.length]) })), size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, head.length);
  return new Blob([te.encode(MAGIC), size, head, body, ...files.map(([, b]) => b)], { type: "application/octet-stream" });
}
/** {copy: text, files: Map of id to a slice of the blob}, or a word for what is wrong: "none" (no such backup), "cut" (not all of it is there), "newer". */
export async function unpack(blob) {
  const bytes = async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer()), first = await bytes(0, 8);
  if (first.length < 8 || String.fromCharCode(...first.subarray(0, 4)) !== MAGIC) return "none";
  const n = new DataView(first.buffer).getUint32(4); let head;
  if (8 + n > blob.size) return "cut";
  try { head = JSON.parse(td.decode(await bytes(8, 8 + n))); } catch (e) { return "none"; }
  if (!head || typeof head !== "object" || head.app !== "qr-vault" || head.kind !== "backup") return "none";
  if (head.v !== 1) return "newer";
  const whole = (x) => Number.isSafeInteger(x) && x >= 0;
  if (!whole(head.copy) || !Array.isArray(head.files) || !head.files.every((f) => Array.isArray(f) && ID.test(f[0]) && whole(f[1]))) return "none";
  let at = 8 + n + head.copy; const files = new Map();
  if (at + head.files.reduce((s, f) => s + f[1], 0) !== blob.size) return "cut";
  for (const [id, size] of head.files) { files.set(id, blob.slice(at, at + size)); at += size; }
  try { return { copy: td.decode(await bytes(8 + n, 8 + n + head.copy)), files }; } catch (e) { return "none"; }
}
