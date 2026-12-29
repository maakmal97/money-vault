/* say.js: what a fault means, in words. */
const SAID = {
  offline: "There is no connection, so nothing was saved or read.",
  unsure: "The connection dropped before the answer came, so it may or may not have been saved. Try again when there is signal.",
  signedout: "Your sign-in has ended, and it was not saved. Leave this as it is: open the vault's address in another tab, sign in there, then come back and save again.",
  refused: "The vault's store did not take that. It was not saved.",
  clash: "This was changed on another device a moment ago. What stands now is shown behind this sheet. Save again to write yours over it.",
  moved: "The vault was changed on another device. Try once more.",
  locked: "The vault locked first. Unlock it and save again.",
  other: "That copy is of another vault, not of the one that stands here.",
  shape: "That is not a copy of this vault.",
  cut: "That backup is not whole: part of it was lost on the way. Copy it again from where you keep it.",
  newer: "That backup was made by a newer vault than this page. Close the page, open it again and try once more.",
  tampered: "What the store sent back does not match its seals, so nothing of it was used.",
};
export const words = (e) => (e && SAID[e.code]) || "Something went wrong. It was not saved.";
/** Run a write; a fault becomes words the form shows. */
export async function tell(p) { try { return await p; } catch (e) { if (!e || !e.code) console.error(e && e.name); throw words(e); } }
