/* The vault in a browser, against the real Worker: made, filled, locked, opened, broken into, brought back. Every name and figure is
 * invented. Runs on this machine's Chromium, or on Chrome where a runner has that. Shots go to test/shots (not kept). */
import { readFileSync } from "node:fs";
import { wipeAll } from "./kit.mjs";
import { open } from "./browser.mjs";

const { w, U, b, ok, tally, device, shot, floors, tab, field, save, noise } = await open("");
let good = 0;      /* what was waited for and came */
const D = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0"); };

/* ---- nobody gets in without a pass ---- */
{ const { c, p } = await device({ width: 390, height: 844 }, { token: "x.y.z" }); const r = await p.goto(U); ok("no pass, no page", r.status() === 401 && !(await p.content()).includes("amb-shell")); ok("and a phone lays the refusal out at its own width", (await p.evaluate(() => innerWidth)) === 390, String(await p.evaluate(() => innerWidth))); await shot(p, "refused"); await c.close(); }

/* ---- made on a phone ---- */
const { c: phone, p } = await device({ width: 390, height: 844 });
const cdp = await phone.newCDPSession(p);
await cdp.send("WebAuthn.enable");
const { authenticatorId: plain } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: false, automaticPresenceSimulation: true } });
await p.goto(U);
await p.getByRole("button", { name: "Begin" }).waitFor();
ok("every file of the page is named with its build", await p.evaluate(() => { const v = "?v=" + document.querySelector("meta[name=build]").content, e = performance.getEntriesByType("resource").map((x) => x.name).filter((x) => /\.(js|css)/.test(x)); return e.length > 12 && e.every((x) => x.endsWith(v)); }));
/* two more pages left standing at the making, for later */
const late = [await phone.newPage(), await phone.newPage()]; for (const q of late) { q.setDefaultTimeout(process.env.CI || process.env.SLOW ? 30000 : 8000); await q.goto(U); await q.getByRole("button", { name: "Begin" }).click(); }
await p.bringToFront();
await shot(p, "setup-1"); await floors(p, "setup");
await p.getByRole("button", { name: "Begin" }).click();
const words = (await p.locator(".amb-plate__value").allTextContents()).map((s) => s.trim());
ok("six words", words.length === 6 && words.every((x) => /^[a-z]+$/.test(x)), words.join(" "));
await shot(p, "setup-2"); await floors(p, "the words");
await p.getByRole("button", { name: "I have written them down" }).click();
ok("the words are off the screen while they are typed back", !(await p.locator(".amb-plate").isVisible()));
await p.locator("input").fill(words.slice(0, 5).join(" ") + " nothing"); await p.getByRole("button", { name: "They match" }).click();
ok("wrong words are not passed", await p.getByText("Not quite the same").isVisible());
await p.locator("input").fill("  " + words.join(" ").toUpperCase()); await p.getByRole("button", { name: "They match" }).click();
const paper = (await p.locator(".amb-plate__value").allTextContents()).join(" ");
ok("fourteen groups", /^([0-9A-Z]{4} ){13}[0-9A-Z]{4}$/.test(paper), paper);
await shot(p, "setup-3"); await floors(p, "the paper key");
await p.getByRole("button", { name: "I have written it down" }).click();
await p.locator("input").fill("0000 0000"); await p.getByRole("button", { name: "It matches" }).click();
ok("a wrong copy of the paper is not passed", await p.getByText("Not the same").isVisible());
ok("nothing is stored before the paper is checked", (await w.db.prepare("SELECT COUNT(*) c FROM keys").first()).c === 0);
await p.locator("input").fill(paper.split(" ").slice(12).join(" ").toLowerCase()); await p.getByRole("button", { name: "It matches" }).click();
/* first a password manager that keeps the passkey and gives no secret: he is told so, and where to save it instead */
const setUp = p.getByRole("button", { name: "Set up the passkey" }), once = p.getByRole("button", { name: "Once more, to finish" }), again = p.getByRole("button", { name: "Try again", exact: true });
await p.evaluate(() => { const get = navigator.credentials.get.bind(navigator.credentials); navigator.credentials.get = async (o) => { const g = await get(o); navigator.credentials.get = get; return { rawId: g.rawId, response: {}, getClientExtensionResults: () => ({}) }; }; });
await setUp.click(); await once.click(); await p.getByText("cannot open a vault with it, so delete it").waitFor(); good++; await shot(p, "setup-4"); await floors(p, "a passkey that cannot open a vault");
/* one that gives no secret but gives back the id it was made with: he is asked before the key is put in it */
await again.click(); await once.click(); await p.getByText("This password manager needs another way.").waitFor(); good++; await shot(p, "setup-5"); await floors(p, "a passkey that keeps the key");
ok("no way in is kept for it", JSON.parse((await w.db.prepare("SELECT doc FROM keys").first()).doc).wraps.every((x) => x.kind !== "passkey"));
/* then one that gives it, but only when the passkey is used */
await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: plain });
const { authenticatorId: full } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true } });
await p.evaluate(() => { const make = navigator.credentials.create.bind(navigator.credentials); navigator.credentials.create = async (o) => { const c = await make(o); c.getClientExtensionResults = () => ({}); navigator.credentials.create = make; return c; }; });
await p.getByRole("button", { name: "Save it somewhere else" }).click(); await setUp.click(); await once.click();
await p.getByRole("heading", { name: "Accounts" }).first().waitFor();
await shot(p, "empty"); await floors(p, "empty accounts");
/* those two: one goes through with it, one is only come back to. Neither makes a second vault, and both say which paper is good */
{ const [q, r] = late, was = (await w.db.prepare("SELECT doc FROM keys").first()).doc, ws = (await q.locator(".amb-plate__value").allTextContents()).map((x) => x.trim());
  await q.getByRole("button", { name: "I have written them down" }).click(); await q.locator("input").fill(ws.join(" ")); await q.getByRole("button", { name: "They match" }).click();
  const k = (await q.locator(".amb-plate__value").allTextContents()).join(" "); await q.getByRole("button", { name: "I have written it down" }).click(); await q.locator("input").fill(k.split(" ").slice(12).join(" ")); await q.getByRole("button", { name: "It matches" }).click();
  await q.getByText("This vault was already made.").waitFor(); good++; await shot(q, "already-made"); await floors(q, "a vault already made");
  await r.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await r.getByText("This vault was already made.").waitFor(); good++;
  ok("the first vault stands as it was", (await w.db.prepare("SELECT doc FROM keys").first()).doc === was); await q.close(); await r.close(); await p.bringToFront(); }

/* ---- filled ---- */
/** An answer held back until he has gone on: `ask` sends it, `then` is what he does meanwhile. */
const stalled = async (glob, ask, then) => { let go; const gate = new Promise((r) => (go = r)); await p.route(glob, async (r) => { const got = await r.fetch(); await gate; await r.fulfill({ response: got }); }); const came = p.waitForResponse(glob); await ask(); await then(); go(); await came; await p.unroute(glob); };
/** A write whose answer comes after its sheet was shut (`leave`) and another form typed in: it is said, and the form stands. */
const outlived = async (what, said, ask, leave, glob = "**/api/commit") => { const d = p.locator("#sheet");
  await stalled(glob, ask, async () => { await leave(); await p.locator("dialog[open]").waitFor({ state: "detached" }); await tab(p, "Accounts"); await p.getByRole("button", { name: "Add an account" }).click(); await field(p, "Name").fill("TYPED MEANWHILE"); });
  await p.locator(".amb-toast.is-on", { hasText: said }).waitFor(); ok("a form opened since stands when " + what + " lands late", await d.evaluate((e) => e.open && [...e.querySelectorAll("input")].some((i) => i.value === "TYPED MEANWHILE"))); await d.evaluate((e) => { if (e.open) e.close(); }); };
const leave = async () => { await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); await p.clock.setSystemTime(await p.evaluate(() => Date.now() + 120e3));
  await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); await p.getByText("Vault locked").waitFor(); };
const typedAfterLock = async (what, said, ask, enter) => { const d = p.locator("#sheet");
  await stalled("**/api/commit", ask, async () => { await p.waitForTimeout(300); await leave(); await enter(); await tab(p, "Accounts"); await p.getByRole("button", { name: "Add an account" }).click(); await field(p, "Name").fill("TYPED MEANWHILE"); });
  await p.locator(".amb-toast.is-on", { hasText: said }).waitFor(); ok("a form opened after the lock stands when " + what + " lands late", await d.evaluate((e) => e.open && [...e.querySelectorAll("input")].some((i) => i.value === "TYPED MEANWHILE"))); await d.evaluate((e) => { if (e.open) e.close(); }); };
const press1 = (n) => p.locator("dialog").getByRole("button", { name: n, exact: true }).click();
await p.getByRole("button", { name: "Add an account" }).click();
await shot(p, "form-account"); await floors(p, "the account form");
await save(p).catch(() => {}); ok("a name is asked for", await p.getByText("Give it a name.").isVisible());
await field(p, "Name").fill("Meridian Current"); await field(p, "Bank or wallet").fill("Meridian Bank"); await field(p, "Account number").fill("5123 0098 4471"); await field(p, "Balance today").fill("12,x"); await p.locator("dialog button[type=submit]").click();
ok("a figure that is no figure is refused", await p.getByText("Write it as 1,234.50.").isVisible());
await field(p, "Balance today").fill("18,420.00"); await save(p);
await p.locator("#record").waitFor(); ok("a new record opens", (await p.locator("#record").textContent()) === "Meridian Current");
await shot(p, "account"); await floors(p, "an account");
ok("the number is hidden", !(await p.locator("#screen").innerHTML()).includes("5123 0098") && !(await p.locator("#screen").innerHTML()).includes("51230098"));
await p.locator(".amb-secret").click(); ok("and shows on a tap", (await p.locator(".amb-secret .amb-plate__value").textContent()) === "5123 0098 4471");
await p.locator("#bar a[aria-label=Back]").click();
const addAcc = async (name, bal, more = async () => {}) => { await tab(p, "Accounts"); await p.getByRole("button", { name: "Add an account" }).click(); await field(p, "Name").fill(name); await more(); await field(p, "Balance today").fill(bal); await save(p); };
await addAcc("Harbour Savings", "62,300.50", () => field(p, "Kind").selectOption("Savings"));
await addAcc("Travel wallet", "300.00", async () => { await field(p, "Kind").selectOption("E-wallet"); await field(p, "Currency").selectOption("USD"); await field(p, "One of it in MYR").fill("4.05"); });
await tab(p, "Accounts"); await p.getByText("3 accounts").waitFor(); ok("what he holds is added up in MYR", (await p.locator(".amb-lede__figure").first().textContent()).includes("81,935.50"), await p.locator(".amb-lede__figure").first().textContent());

await tab(p, "Cards"); await p.getByRole("button", { name: "Add a card" }).click();
await field(p, "Name").fill("Atlas Platinum"); await field(p, "Bank").fill("Atlas"); await field(p, "Card number").fill("5555 5555 5555 4445"); await field(p, "Expires").fill("0829"); await field(p, "Limit").fill("20,000"); await field(p, "Owed today").fill("6,400.00");
await field(p, "Payment due on day").selectOption(String(new Date(Date.now() + 5 * 864e5).getDate())); await field(p, "Note").fill("pin 1234"); await p.locator("dialog button[type=submit]").click();
ok("a digit that is wrong is caught", await p.getByText("A digit is wrong").isVisible()); ok("a PIN in the note is caught", await p.getByText("Keep the CVV and the PIN out").isVisible());
await field(p, "Card number").fill("5555 5555 5555 4444"); await field(p, "Note").fill("The blue one"); await floors(p, "the card form"); await save(p);
await p.locator("#record").waitFor(); await shot(p, "card"); await floors(p, "a card");
ok("the expiry is set right", (await p.locator("#screen").textContent()).includes("08/29"));

await tab(p, "Loans"); await p.getByRole("button", { name: "Add a loan" }).click();
await field(p, "Name").fill("Home"); await field(p, "Borrowed").fill("450,000"); await field(p, "Rate").fill("4.1"); await field(p, "Instalments in all").fill("420"); await field(p, "First instalment on").fill("2024-03-01"); await save(p);
await p.locator("#record").waitFor(); await shot(p, "loan"); await floors(p, "a loan");
await p.locator(".amb-input--amount").fill("500"); ok("paying more says what it saves", /ends \d+ months sooner/.test(await p.locator("[role=status].amb-basis").textContent()));
await tab(p, "Loans"); await p.getByRole("button", { name: "Add a loan" }).click();
await field(p, "Name").fill("Car"); await p.locator("dialog .amb-segment__opt", { hasText: "Flat" }).click(); ok("a flat loan asks for no letter", !(await p.getByText("Owed by the lender").isVisible()));
await field(p, "Borrowed").fill("60,000"); await field(p, "Rate").fill("3"); await field(p, "Instalments in all").fill("60"); await field(p, "First instalment on").fill("2025-01-05"); await save(p);
await p.locator("#record").waitFor(); ok("its instalment is worked out", (await p.locator("#screen").textContent()).includes("MYR 1,150.00"));

/* ---- statements: three months from a CSV, one card's, a PDF ---- */
const M = [-2, -1, 0].map((n) => { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth() + n); return [t.getFullYear(), String(t.getMonth() + 1).padStart(2, "0")]; });
const csvOf = ([y, m], i) => { let at = 5000 + i * 100; const L = [["01", "SALARY ACME SDN BHD", "", 9000], ["02", "HOME LOAN 0" + i, 2100.5, ""], ["03", "STREAMING 88" + i, 55, ""], ["04", "KEDAI RIA 01" + i, 120.25 + i, ""], ["05", "TRANSFER TO SAVINGS", 1000, ""]];
  return "Meridian Bank\r\nDate,Description,Debit,Credit,Balance\r\n" + L.map(([d, t, o, n]) => { at = Math.round((at - (o || 0) + (n || 0)) * 100) / 100; return `${d}/${m}/${y},"${t}",${o ? o.toFixed(2) : ""},${n ? '"9,000.00"' : ""},${at.toFixed(2)}`; }).join("\r\n") + "\r\n"; };
for (let i = 0; i < 3; i++) {
  await tab(p, "Statements"); await p.getByRole("button", { name: "Add a statement" }).click(); await field(p, "Of").selectOption({ label: "Meridian Current" });
  await p.locator("dialog input[type=file]").setInputFiles([{ name: "m.csv", mimeType: "text/csv", buffer: Buffer.from(csvOf(M[i], i)) }, ...(i === 2 ? [{ name: "m.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 invented") }] : [])]);
  await p.getByText("5 lines read.").waitFor(); if (i === 2) { await p.locator("dialog").evaluate((d) => (d.scrollTop = 9999)); await shot(p, "form-statement"); await floors(p, "the statement form"); }
  ok("the balances are taken from the file", (await field(p, "Opening balance").inputValue()) === (5000 + i * 100).toLocaleString("en-GB") + ".00", await field(p, "Opening balance").inputValue());
  await save(p);
}
await p.locator("#record").waitFor(); ok("it adds up", !(await p.locator("#screen").textContent()).includes("Off by")); await shot(p, "statement"); await floors(p, "a statement");
await p.getByRole("button", { name: /KEDAI RIA/ }).click(); await field(p, "What it was for").selectOption("Food"); await p.locator("dialog .amb-segment__opt", { hasText: "Every line" }).click(); await shot(p, "form-line"); await save(p);
await p.getByRole("button", { name: /KEDAI RIA/ }).getByText("Food").waitFor();
await p.getByRole("button", { name: /TRANSFER TO/ }).click(); await field(p, "What it was for").selectOption("Transfer"); await p.locator("dialog .amb-segment__opt", { hasText: "Every line" }).click(); await save(p);
await p.getByRole("button", { name: /m\.pdf/ }).click(); await p.getByRole("button", { name: "Save or share" }).waitFor();
const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Save or share" }).click()]); ok("the file comes back as it went in", readFileSync(await dl.path(), "utf8") === "%PDF-1.4 invented");
await tab(p, "Statements"); await p.getByRole("button", { name: "Add a statement" }).click(); await field(p, "Of").selectOption({ label: "Atlas Platinum" });
await p.locator("dialog input[type=file]").setInputFiles({ name: "c.csv", mimeType: "text/csv", buffer: Buffer.from(`Date,Merchant,Amount\n03/${M[2][1]}/${M[2][0]},SHOES,300.00\n04/${M[2][1]}/${M[2][0]},BOOKS,80.00\n05/${M[2][1]}/${M[2][0]},PAYMENT THANK YOU,-200.00`) });
await p.getByText("1 in, 2 out.").waitFor(); await field(p, "Opening balance").fill("6,000"); await field(p, "Closing balance").fill("6,200"); await save(p);
await p.locator("#record").waitFor(); ok("one that does not add up says by how much", (await p.locator("#screen").textContent()).includes("Off by MYR 20.00"));
await tab(p, "Statements"); ok("and in the list of them, with its money", await p.locator("a.amb-row", { hasText: "Off by MYR 20.00" }).count() === 1); await shot(p, "statements"); await floors(p, "statements");
await tab(p, "Accounts"); await shot(p, "accounts"); await floors(p, "accounts"); await tab(p, "Cards"); await shot(p, "cards"); await floors(p, "cards"); await tab(p, "Loans"); await shot(p, "loans"); await floors(p, "loans");
for (const [t, n, v] of [["Accounts", "Harbour Savings", "50,000"], ["Accounts", "Travel wallet", "200"], ["Cards", "Atlas Platinum", "5,100"]]) {
  await tab(p, t); await p.locator("a.amb-row[href*='" + t.toLowerCase() + "/']", { hasText: n }).last().click(); await p.getByRole("button", { name: /^Update/ }).click(); if (n === "Travel wallet") ok("its last figure is said in its own money", await p.getByText(/^Last: USD 300\.00 on /).isVisible(), await p.locator("dialog .amb-field__hint").allTextContents().then((x) => x.join(" | "))); await field(p, /Balance|Owed/).fill(v); await p.locator("dialog input[type=date]").fill(D(-65)); await save(p);
}
await shot(p, "card-2"); await floors(p, "a card with its figures");
await tab(p, "Analysis"); await p.getByText("Net worth, MYR").waitFor(); await shot(p, "analysis"); await floors(p, "analysis");
ok("what comes round is found", (await p.locator("#screen").textContent()).includes("STREAMING")); ok("a transfer is not spending", !(await p.locator("#screen").textContent()).includes("Transfer,"));
await p.locator("#screen").evaluate((s) => (s.scrollTop = 700)); await shot(p, "analysis-2");

/* ---- the lock ---- */
await tab(p, "Accounts"); await p.getByRole("button", { name: "Add an account" }).click(); await field(p, "Name").fill("Half typed");
await p.mouse.click(195, 4); ok("a tap beside a form asks before it goes", await p.getByText("Not saved yet.").isVisible() && await p.locator("dialog[open]").isVisible()); await p.getByRole("button", { name: "Keep editing" }).click();
await p.clock.install(); await p.locator("dialog input").first().press("End"); await p.clock.fastForward(4 * 60e3 + 50e3); ok("open at 4 min 50 s", await p.locator("dialog[open]").isVisible()); await p.clock.fastForward(15e3);
await p.getByText("Vault locked").waitFor(); { const at = await p.evaluate(() => { const r = (q) => [...document.querySelectorAll("#screen " + q)].pop().getBoundingClientRect(); return [Math.round(r(".amb-glyph").top), Math.round(r("button").bottom)]; }); ok("the lock screen starts near the top, and the whole of it is seen on a 700 high phone", at[0] < 100 && at[1] <= 700, String(at)); } await shot(p, "locked"); await floors(p, "the lock screen");
const left = async () => p.evaluate(() => document.documentElement.outerHTML + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.title + location.href);
/* the six words two by two: one alone may be a word the page has of its own ("ouch" is in "touch") */
{ const t = await left(), found = ["Meridian", "Half typed", "4471", "81,9", "Atlas", ...words.slice(1).map((x, i) => words[i] + " " + x)].filter((x) => t.includes(x)); ok("nothing it held is in the locked page, nor kept on the device", !found.length, found.join()); }
/* the eye in the box: the words show and hide with the box still in focus (a blur puts the phone's keyboard down) and the caret kept */
{ const box = p.locator("input"), eye = p.getByRole("button", { name: "Show the words" });
  const now = () => box.evaluate((f) => ({ type: f.type, at: document.activeElement === f, a: f.selectionStart, blurs: self.__blurs, on: f.nextElementSibling.getAttribute("aria-pressed"), named: f.labels.length === 1 && f.labels[0].textContent }));
  await box.fill("some other words"); await box.evaluate((f) => { self.__blurs = 0; f.addEventListener("blur", () => self.__blurs++); f.setSelectionRange(4, 4); });
  const eb = await eye.boundingBox(), fb = await box.boundingBox();
  ok("the eye is in the box, a full tap", eb.width >= 44 && eb.height >= 44 && eb.x > fb.x && eb.x + eb.width <= fb.x + fb.width && eb.y >= fb.y && eb.y + eb.height <= fb.y + fb.height, JSON.stringify([eb, fb]));
  await eye.tap(); const a = await now(); await shot(p, "locked-shown");
  ok("a tap shows the words and the keyboard stays", a.type === "text" && a.at && !a.blurs && a.a === 4 && a.on === "true", JSON.stringify(a));
  await eye.tap(); const b = await now();
  ok("a second tap hides them and the keyboard stays", b.type === "password" && b.at && !b.blurs && b.a === 4 && b.on === "false", JSON.stringify(b));
  ok("the box is named by its label alone, with no button outside it", b.named === "Your six words" && await p.getByRole("button", { name: /them$/ }).count() === 0, String(b.named)); }
await p.locator("input").fill("some other words than these ones"); await p.getByRole("button", { name: "Unlock" }).click(); await p.getByText("Those words do not open this vault.").waitFor();
await p.getByRole("button", { name: "Use the passkey" }).click(); await p.locator("dialog[open]").waitFor();
ok("the passkey opens it, and what was being typed is back", (await field(p, "Name").inputValue()) === "Half typed");
await p.locator("dialog button[aria-label=Close]").click(); await p.getByRole("button", { name: "Throw it away" }).click();
await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
ok("left, it shows nothing", (await p.locator(".amb-shell").evaluate((e) => getComputedStyle(e).visibility)) === "hidden");
await p.clock.fastForward(30e3); await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); ok("back in half a minute it is still open", await p.locator("#dock").isVisible());
await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); await p.clock.setSystemTime(Date.now() + 3600e3);   /* a phone stops a hidden page's timers: only the clock has moved */
await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }); await p.getByText("Vault locked").waitFor(); good++;
await p.clock.resume();
await p.getByRole("button", { name: "Use the paper key" }).click(); await p.locator("input").fill(paper); await p.getByRole("button", { name: "Unlock" }).click(); await p.locator("#dock").waitFor(); good++;

/* ---- settings: words changed, a delete brought back ---- */
await p.locator("#bar a[aria-label=Settings]").click(); await p.getByRole("heading", { name: "Ways in" }).waitFor(); await shot(p, "settings"); await floors(p, "settings");
/* the passkey taken out and another made, by one that gives its secret as it is made: one tap */
await p.getByRole("button", { name: /Added/ }).click(); await outlived("a passkey taken out", "Passkey taken out", () => press1("Take it out"), () => press1("Keep it")); await p.locator("#bar a[aria-label=Settings]").click();
await p.getByRole("button", { name: "Add a passkey for this device" }).click(); await p.locator("dialog input").fill(words.join(" ")); await p.getByRole("button", { name: "Go on" }).click();
await setUp.waitFor(); await shot(p, "passkey"); await floors(p, "adding a passkey"); await setUp.click(); await p.locator("dialog[open]").waitFor({ state: "detached" }); await p.getByRole("button", { name: /Added/ }).waitFor(); good++;
/* and by a password manager that gives no secret, used all the same: from here on it is the way in, every lock below included */
await p.getByRole("button", { name: /Added/ }).click(); await p.getByRole("button", { name: "Take it out" }).click(); await p.locator("dialog[open]").waitFor({ state: "detached" });
await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: full }); await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: false, automaticPresenceSimulation: true } });
await p.getByRole("button", { name: "Add a passkey for this device" }).click(); await p.locator("dialog input").fill(words.join(" ")); await p.getByRole("button", { name: "Go on" }).click();
await setUp.click(); await once.click(); await p.getByRole("button", { name: "Use it this way" }).waitFor(); await shot(p, "passkey-id"); await floors(p, "the key kept in the passkey"); 
/* its answer comes after a lock and an unlock: the form he is in by then stands */
await typedAfterLock("a new passkey", "Passkey added", () => press1("Use it this way"), async () => { await p.locator("#screen input").fill(words.join(" ")); await p.getByRole("button", { name: "Unlock" }).click(); await p.locator("#dock").waitFor(); }); await p.locator("#bar a[aria-label=Settings]").click();
ok("its secret is not in what is stored", await (async () => { const d = (await w.db.prepare("SELECT doc FROM keys").first()).doc, k = JSON.parse(d).wraps.find((x) => x.kind === "passkey"); return k.by === "id" && Object.keys(k).sort().join() === "at,by,cred,ct,id,iv,kind,label,salt"; })());
await p.getByRole("button", { name: /Six words/ }).click(); await shot(p, "ask-again"); await floors(p, "asked again"); await p.locator("dialog").getByRole("button", { name: "Use the passkey" }).click();
await p.getByText("Your new six words").waitFor(); const words2 = (await p.locator("dialog .amb-plate__value").allTextContents()).map((s) => s.trim());
await p.getByRole("button", { name: "I have written them down" }).click(); await p.locator("dialog input").fill(words2.join(" "));
/* pressed twice, and shut, while it is being sealed: it is sealed once and right, or the unlock below fails */
await p.evaluate(() => { const b = [...document.querySelectorAll("dialog button")], at = (t) => b.find((x) => x.textContent === t || x.getAttribute("aria-label") === t); const go = at("They match"), x = at("Close"); go.click(); for (const t of [10, 40, 80]) setTimeout(() => { go.click(); x.click(); }, t); });
await p.locator("dialog[open]").waitFor({ state: "detached" });
/* a new paper key half copied as the vault locks: he is told which paper to keep */
const enter = async () => { await p.getByRole("button", { name: "Use the passkey" }).click(); await p.locator("#dock").waitFor(); };
await p.getByRole("button", { name: /Paper key/ }).click(); await p.locator("dialog").getByRole("button", { name: "Use the passkey" }).click(); await p.getByText("Your new paper key").waitFor(); ok("a sheet is in the mood of the page under it", await p.evaluate(() => document.getElementById("sheet").dataset.mood === "slate")); await shot(p, "new-paper"); await floors(p, "a new paper key");
await leave(); await p.getByText("The new paper key was not saved.").waitFor(); good++; await shot(p, "cut-short"); await floors(p, "the lock screen after a change cut short"); await enter();
/* the answer to a new paper key lost: both papers are to be kept, whatever he does next, until one press is known to have landed */
const unheard = async (check) => { await p.route("**/api/commit", async (r) => { await r.fetch(); await r.abort(); }); if (check) await p.route("**/api/vault", (r) => r.abort()); }, heard = async () => { await p.unroute("**/api/commit"); await p.unroute("**/api/vault"); };
const newPaper = async () => { await p.locator("#bar a[aria-label=Settings]").click(); await p.getByRole("button", { name: /Paper key/ }).click(); await p.locator("dialog").getByRole("button", { name: "Use the passkey" }).click(); await p.getByText("Your new paper key").waitFor();
  const t = (await p.locator("dialog .amb-plate__value").allTextContents()).join(" "); await p.getByRole("button", { name: "I have written it down" }).click(); await p.locator("dialog input").fill(t.split(" ").slice(12).join(" ")); return t; };
const press = () => p.getByRole("button", { name: "It matches" }).click();
await newPaper(); await unheard(true); await press(); await p.getByText("Keep both papers. Press again").waitFor(); await heard(); await press(); await p.locator("dialog[open]").waitFor({ state: "detached" }); good++;
await newPaper(); await unheard(true); await press(); await p.getByText("Keep both papers. Press again").waitFor(); await heard();
await p.route("**/api/commit", (r) => r.abort()); await press(); await p.getByText("Keep both papers").waitFor(); await p.waitForFunction(() => !document.querySelector("dialog [aria-disabled=true]")); await heard();
await leave(); await p.getByText("Keep both papers for now.").waitFor(); good++; await p.getByRole("button", { name: "Bring a saved copy back" }).click(); await p.getByRole("button", { name: "Back" }).click(); ok("and it is still said after a look elsewhere", await p.getByText("Keep both papers for now.").isVisible()); await enter();
const paper2 = await newPaper(); await unheard(true); await press(); await p.getByText("Keep both papers. Press again").waitFor(); await heard(); await p.locator("dialog button[aria-label=Close]").click(); await p.getByText("may or may not have been saved").waitFor(); good++; await shot(p, "both-papers"); await floors(p, "told to keep both"); await p.getByRole("button", { name: "I have both" }).click();
await p.locator("dialog[open]").waitFor({ state: "detached" }); await p.locator("#bar button[aria-label='Lock the vault']").click(); await p.getByRole("button", { name: "Use the paper key" }).click(); await p.locator("input").fill(paper2); await p.getByRole("button", { name: "Unlock" }).click(); await p.locator("#dock").waitFor(); good++;
/* a new secret whose way in is still being worked out as the vault locks opens nothing over the lock; one whose answer comes after the unlock leaves the form he is in */
for (const [what, name] of [["a new paper key", /Paper key/], ["a new passkey", "Add a passkey for this device"]]) {
  await p.locator("#bar a[aria-label=Settings]").click(); await p.getByRole("button", { name }).click();
  await p.evaluate(() => { const get = navigator.credentials.get.bind(navigator.credentials); navigator.credentials.get = async (o) => { navigator.credentials.get = get; const g = await get(o); await new Promise((r) => (self.__give = r)); return g; }; });
  await p.locator("dialog").getByRole("button", { name: "Use the passkey" }).click(); await p.waitForFunction(() => self.__give); await leave(); await p.evaluate(() => { self.__give(); self.__give = null; }); await p.waitForTimeout(1500);
  ok(what + " worked out after the lock opens nothing over it", !(await p.locator("dialog[open]").count()) && await p.getByText("Vault locked").isVisible()); await p.locator("#sheet").evaluate((d) => { if (d.open) d.close(); }); await enter();
  await p.clock.fastForward(5 * 60e3 + 5e3); await p.waitForTimeout(200); ok("and it locks at five minutes after " + what, await p.getByText("Vault locked").isVisible()); if (await p.getByText("Vault locked").isVisible()) await enter(); }
await newPaper(); await typedAfterLock("a new paper key", "paper key is in", press, enter);
/* the way in worked out after he shut the asking and went on: his form stands */
await p.locator("#bar a[aria-label=Settings]").click(); await p.getByRole("button", { name: /Paper key/ }).click(); await p.evaluate(() => { const get = navigator.credentials.get.bind(navigator.credentials); navigator.credentials.get = async (o) => { navigator.credentials.get = get; const g = await get(o); await new Promise((r) => (self.__give = r)); return g; }; });
await p.locator("dialog").getByRole("button", { name: "Use the passkey" }).click(); await p.waitForFunction(() => self.__give); await p.locator("dialog button[aria-label=Close]").click(); await tab(p, "Accounts"); await p.getByRole("button", { name: "Add an account" }).click(); await field(p, "Name").fill("TYPED MEANWHILE"); await p.evaluate(() => { self.__give(); self.__give = null; }); await p.waitForTimeout(1500);
ok("a way in worked out after he went on leaves his form", await p.locator("#sheet").evaluate((d) => d.open && [...d.querySelectorAll("input")].some((i) => i.value === "TYPED MEANWHILE"))); await p.locator("#sheet").evaluate((d) => { if (d.open) d.close(); });
/* one paper key's answer while the next is being copied: the next is still being held, and a lock says which paper to throw away */
await newPaper(); await stalled("**/api/commit", press, async () => { await p.waitForTimeout(300); await leave(); await enter(); await newPaper(); }); await p.waitForTimeout(500);
ok("an earlier paper key's answer leaves the next one's sheet, and is not said over it", await p.getByRole("button", { name: "It matches" }).isVisible() && !(await p.locator(".amb-toast.is-on", { hasText: "is in" }).count())); await leave(); ok("and a lock says the next was not saved", await p.getByText("The new paper key was not saved.").isVisible()); await enter();
/* a PDF chosen, then the lock: it is asked for again by name */
await tab(p, "Statements"); await p.getByRole("button", { name: "Add a statement" }).click(); await p.locator("dialog input[type=file]").setInputFiles({ name: "kept.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 x") }); await p.getByText("kept.pdf will be sealed").waitFor();
await leave(); await enter(); await p.getByText("Choose kept.pdf again.").waitFor(); good++; await p.locator("dialog button[aria-label=Close]").click(); await p.getByRole("button", { name: "Throw it away" }).click();
/* a file asked for on a slow line, then the lock: nothing opens over it */
await p.locator("a.amb-row[href*='statements/']", { hasText: "Meridian" }).first().click(); let arrived; const slow = new Promise((r) => (arrived = r));
await p.route("**/api/file/*", async (r) => { const got = await r.fetch(); await slow; await r.fulfill({ response: got }); });
await p.getByRole("button", { name: /m\.pdf/ }).click(); await p.locator("#bar button[aria-label='Lock the vault']").click(); await p.getByText("Vault locked").waitFor(); arrived(); await p.waitForTimeout(500);
ok("a file that arrives after the lock opens nothing", !(await p.locator("dialog[open]").count())); await p.unroute("**/api/file/*");
/* the same file, once he has gone on to something else: what he has opened stands, typed in or not, and he is told; and a night's copy that comes after the lock opens nothing */
{ const kept = p.getByRole("button", { name: /m\.pdf/ }), night = p.locator("ul[aria-label='Nightly copies'] button").first(), sheet = p.locator("#sheet"), away = () => sheet.evaluate((d) => { if (d.open) d.close(); });
  const holds = (t) => sheet.evaluate((d, x) => d.open && (d.textContent.includes(x) || [...d.querySelectorAll("input")].some((i) => i.value === x)), t), named = () => sheet.evaluate((d) => (d.open ? d.querySelector("h2").textContent : "no sheet"));
  const behind = async (...a) => { await stalled(...a); await p.waitForTimeout(500); };
  await enter(); await behind("**/api/file/*", () => kept.click(), async () => { await p.getByRole("button", { name: "Add a line" }).click(); await field(p, "Line").fill("TYPED MEANWHILE"); });
  ok("a file that comes late leaves the form he has typed in, and he is told", await holds("TYPED MEANWHILE") && await p.locator(".amb-toast.is-on", { hasText: "Ask for it again" }).isVisible(), await named()); await shot(p, "late"); await floors(p, "a file come late"); await away();
  await behind("**/api/file/*", () => kept.click(), () => p.getByRole("button", { name: "Delete", exact: true }).click()); ok("and a sheet that is no form", await holds("Delete this statement?"), await named()); await away();
  await (await w.mf.getWorker()).scheduled({ scheduledTime: new Date(), cron: "x" }); await p.goto(U + "/#/settings/copies"); await night.waitFor();
  await behind("**/api/copies/2*", () => night.click(), async () => { await p.locator("#bar button[aria-label='Lock the vault']").click(); await p.getByText("Vault locked").waitFor(); }); ok("a night's copy that comes after the lock opens nothing", (await named()) === "no sheet", await named()); await away(); }
/* what was just saved is not named over the lock */
await enter(); await tab(p, "Accounts"); await p.getByText("Meridian Current").first().click(); await p.getByRole("button", { name: "Edit", exact: true }).click(); await field(p, "Note").fill("noted"); await save(p); await p.locator("#bar button[aria-label='Lock the vault']").click(); await p.getByText("Vault locked").waitFor(); await p.waitForTimeout(100);
{ const t = await left(); ok("no toast outlives the lock", !(await p.locator(".amb-toast.is-on").count()) && !t.includes("Saved") && !t.includes("Meridian")); }
await p.getByRole("button", { name: "Bring a saved copy back" }).click(); await p.getByText("Choose a saved copy").waitFor(); await floors(p, "bringing back over a vault");
/* a night's copy asked for there, then Back and the words half typed: the copy does not take the box from under his fingers */
{ const box = p.locator("#screen input"); await stalled("**/api/copies/2*", () => p.locator("ul[aria-label='Nightly copies'] button").first().click(), async () => { await p.getByRole("button", { name: "Back" }).click(); await box.pressSequentially("half "); });
  await p.waitForTimeout(500); await p.keyboard.type("typed"); ok("a night's copy come late leaves the words being typed", (await box.inputValue()) === "half typed" && await p.getByRole("button", { name: "Unlock" }).isVisible(), await box.inputValue()); await box.fill(""); }
await enter(); await p.locator("#bar a[aria-label=Settings]").click();
await tab(p, "Accounts"); await p.getByText("Travel wallet").click(); await p.getByRole("button", { name: "Delete" }).click(); await p.getByRole("button", { name: "Delete it" }).click(); await p.locator("dialog[open]").waitFor({ state: "detached" });
await p.locator("#top", { hasText: "Accounts" }).waitFor(); ok("deleted", !(await p.locator(".amb-row", { hasText: "Travel wallet" }).count()));
await p.goto(U + "/#/settings/history"); await p.reload(); await p.getByText("Vault locked").waitFor(); good++;
await p.locator("input").fill(words.join(" ")); await p.getByRole("button", { name: "Unlock" }).click(); await p.getByText("Those words do not open this vault.").waitFor(); good++;
await p.locator("input").fill(words2.join(" ")); await p.getByRole("button", { name: "Unlock" }).click();
await p.getByRole("button", { name: /Travel wallet/ }).first().click(); await p.getByRole("button", { name: "Bring it back" }).click(); await p.locator("dialog[open]").waitFor({ state: "detached" });
await shot(p, "history"); await floors(p, "history"); await tab(p, "Accounts"); ok("brought back", await p.getByText("Travel wallet").isVisible());
/* every write that shuts a sheet, on a slow line: it shuts its own, and never the one he has opened since */
{ const cross = () => p.locator("dialog button[aria-label=Close]").click(), submit = () => p.locator("dialog button[type=submit]").click(), passing = () => p.locator("a.amb-row", { hasText: "Passing one" }).click();
  await p.getByRole("button", { name: "Add an account" }).click(); await field(p, "Name").fill("Passing one"); await outlived("a new account", "Passing one added", submit, async () => { await cross(); await press1("Throw it away"); });
  await tab(p, "Accounts"); await passing(); await p.getByRole("button", { name: "Delete", exact: true }).click(); await outlived("a delete", "Deleted", () => press1("Delete it"), () => press1("Keep it"));
  await p.goto(U + "/#/settings/history"); await p.getByRole("button", { name: /Passing one/ }).first().click(); await outlived("one brought back", "Brought back", () => press1("Bring it back"), () => press1("Leave it"));
  await tab(p, "Statements"); await p.locator("a.amb-row", { hasText: "Meridian" }).first().click(); await p.getByRole("button", { name: /KEDAI RIA/ }).click(); await outlived("a line", "Saved", submit, cross);
  /* a line added by hand, saved, and the lock before the answer: it went in, and the form is not given back to be saved a second time */
  await tab(p, "Statements"); await p.locator("a.amb-row", { hasText: "Meridian" }).first().click(); await p.getByRole("button", { name: "Add a line" }).click(); await field(p, "Line").fill("ONCE ONLY"); await field(p, "Amount").fill("1");
  await stalled("**/api/commit", submit, async () => { await p.waitForTimeout(500); await leave(); await enter(); await p.waitForTimeout(500); }); await p.waitForTimeout(500);
  ok("a line saved as the vault locked is not offered again", !(await p.locator("dialog[open]").count()) && await p.getByRole("button", { name: /ONCE ONLY/ }).count() === 1); await p.locator("#sheet").evaluate((d) => { if (d.open) d.close(); });
  /* a line half typed and never saved is given back, though the statement was changed meanwhile */
  await p.getByRole("button", { name: "Add a line" }).click(); await field(p, "Line").fill("HALF A LINE");
  { const { c, p: q } = await device({ width: 1180, height: 820 }); await q.goto(U); await q.locator("input").fill(words2.join(" ")); await q.getByRole("button", { name: "Unlock" }).click(); await q.locator("#dock").waitFor(); await tab(q, "Statements"); await q.locator("a.amb-row", { hasText: "Meridian" }).first().click(); await q.getByRole("button", { name: /ONCE ONLY/ }).click(); await field(q, "Amount").fill("2"); await save(q); await c.close(); }
  await leave(); await enter(); await p.waitForTimeout(500); ok("a line half typed comes back after the lock, whatever else changed", await p.locator("#sheet").evaluate((d) => d.open && [...d.querySelectorAll("input")].some((i) => i.value === "HALF A LINE"))); await p.locator("#sheet").evaluate((d) => { if (d.open) d.close(); });
  /* a line is taken out on a second word, and Keep it leaves what he has typed */
  const one = p.getByRole("button", { name: /ONCE ONLY/ }); await one.click(); await field(p, "Line").fill("ONCE ONLY, SAID"); await press1("Take this line out"); ok("a line is not taken out at one tap", await p.locator("dialog[open]").isVisible() && await p.getByText("Take this line out?").isVisible() && await one.count() === 1);
  await p.locator("dialog").getByRole("button", { name: "Keep it", exact: true }).scrollIntoViewIfNeeded(); await shot(p, "take-out"); await floors(p, "a line about to be taken out"); await press1("Keep it"); ok("and Keep it keeps what was typed", (await field(p, "Line").inputValue()) === "ONCE ONLY, SAID" && !(await p.getByText("Take this line out?").count()));
  await press1("Take this line out"); await stalled("**/api/commit", () => press1("Take it out"), async () => { await p.getByText("Taking it out").waitFor({ timeout: 2000 }).catch(() => {}); ok("once it is being sent there is nothing left to keep", !(await p.locator("dialog").getByRole("button", { name: "Keep it", exact: true }).count())); }); await p.locator("dialog[open]").waitFor({ state: "detached" }); ok("the second tap takes it out", !(await one.count()));
  await tab(p, "Statements"); await p.getByRole("button", { name: "Add a statement" }).click(); await field(p, "Of").selectOption({ label: "Passing one" }); await field(p, "From").fill(D(-40)); await field(p, "To").fill(D(-10)); await field(p, "Opening balance").fill("0"); await field(p, "Closing balance").fill("1");
  await p.locator("dialog input[type=file]").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: Buffer.from("an invented picture") }); await p.getByText("page.png will be sealed").waitFor(); await outlived("a statement whose file is still going up", "Statement added", submit, async () => { await cross(); await press1("Throw it away"); }, "**/api/file/*");
  await p.goto(U + "/#/settings/rules"); await p.locator("ul[aria-label='Sorting rules'] button").first().click(); await outlived("a rule taken out", "Rule taken out", () => press1("Take the rule out"), () => press1("Keep it"));
  await tab(p, "Accounts"); await passing(); await p.getByRole("button", { name: "Delete", exact: true }).click(); await press1("Delete it"); await p.locator("dialog[open]").waitFor({ state: "detached" }); }

/* ---- a second device, wide, in both lights; two at once ---- */
const SIZES = [["wide", { width: 1440, height: 900 }, "light"], ["laptop", { width: 1180, height: 820 }, "dark"], ["small", { width: 320, height: 640 }, "dark"], ["dark", { width: 390, height: 844 }, "dark"], ["held", { width: 844, height: 390 }, "light"], ["tablet", { width: 768, height: 1024 }, "light"]];
await Promise.all(SIZES.map(async ([name, size, scheme]) => {
  const { c, p: q } = await device(size, { colorScheme: scheme }); q.setDefaultTimeout(30000);
  await q.goto(U); await q.getByText("Vault locked").waitFor(); ok(name + ": the lock stands over its words, near the top", await q.evaluate(() => { const g = document.querySelector("#screen .amb-glyph").getBoundingClientRect(), t = document.querySelector("#screen h1").getBoundingClientRect(); return g.top < 100 && g.bottom <= t.top && Math.abs((g.left + g.right) / 2 - (t.left + t.right) / 2) < 2; })); await shot(q, name + "-locked"); await floors(q, name + " locked");
  await q.locator("input").fill(words2.join(" ")); await q.getByRole("button", { name: "Unlock" }).click(); await q.locator("#dock").waitFor();
  const still = () => q.waitForFunction(() => !document.querySelector(".amb-glide") && document.getAnimations().every((a) => a.playState !== "running"));
  for (const t of ["Accounts", "Cards", "Loans", "Statements", "Analysis"]) {
    await tab(q, t); await still(); await shot(q, name + "-" + t.toLowerCase()); await floors(q, name + " " + t);
    if (t !== "Analysis") { await q.locator("#screen .amb-list--card a.amb-row[href*='" + t.toLowerCase() + "/']").first().click(); await q.locator("#record").waitFor(); await shot(q, name + "-" + t.toLowerCase() + "-open"); await floors(q, name + " " + t + " open"); }
  }
  await q.goto(U + "/#/settings"); await q.getByRole("heading", { name: "Ways in" }).waitFor(); await still(); await shot(q, name + "-settings"); await floors(q, name + " settings");
  await q.goto(U + "/#/settings/history"); await q.locator(".amb-row", { hasText: "Sorting rules" }).first().waitFor(); await shot(q, name + "-history"); await floors(q, name + " history");
  await c.close();
}));
{
  const { c, p: q } = await device({ width: 1180, height: 820 }); await q.goto(U); await q.locator("input").fill(words2.join(" ")); await q.getByRole("button", { name: "Unlock" }).click(); await q.locator("#dock").waitFor();
  await q.getByText("Harbour Savings").first().click(); await q.getByRole("button", { name: "Update the balance" }).click(); await field(q, "Balance").fill("63,000"); await save(q);
  await tab(p, "Accounts"); await p.getByText("Harbour Savings").click(); await p.getByRole("button", { name: "Update the balance" }).click(); await field(p, "Balance").fill("64,000"); await p.locator("dialog button[type=submit]").click();
  await p.getByText("changed on another device").waitFor(); good++; ok("and what stands now is behind the form", (await p.locator("#screen").textContent()).includes("63,000.00")); await save(p); ok("written over on purpose", (await p.locator("#screen").textContent()).includes("64,000.00"));
  await c.close();
}

/* ---- everything lost, both buckets with it, and brought back ---- */
await p.goto(U + "/#/settings"); await p.getByRole("button", { name: "Save a full backup now" }).click(); await p.getByRole("button", { name: "Save or share" }).waitFor();
const [cp] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Save or share" }).click()]), copy = readFileSync(await cp.path()), told = copy.toString("latin1");
ok("the copy cannot be read", copy.length > 5000 && cp.suggestedFilename().endsWith(".vault") && !["Meridian", "Atlas", "Harbour", "4444", "%PDF"].some((x) => told.includes(x)));
await wipeAll(w);
const { c: fresh, p: f } = await device({ width: 390, height: 844 }); await f.goto(U); await f.getByRole("button", { name: "I have a copy" }).click(); await f.getByText("no nightly copies").waitFor(); await shot(f, "bring"); await floors(f, "bringing back");
await f.locator("input[type=file]").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") }); await f.getByText("not a copy of a vault").waitFor();
await f.locator("input[type=file]").setInputFiles({ name: "cut.vault", mimeType: "application/octet-stream", buffer: copy.subarray(0, copy.length - 9) }); await f.getByText("That backup is not whole").waitFor();
await f.locator("input[type=file]").setInputFiles({ name: "b.vault", mimeType: "application/octet-stream", buffer: copy }); await f.getByText("Open the copy").waitFor(); await shot(f, "bring-2"); await floors(f, "opening the copy");
await f.locator("input").fill(words2.join(" ")); await f.getByRole("button", { name: "Bring it back" }).click(); await f.locator("dialog").getByText("The vault is back").waitFor(); ok("and says what came back", /\d+ records and 1 file\./.test(await f.locator("dialog").textContent()) && !(await f.locator("dialog").textContent()).includes("could not"), await f.locator("dialog").textContent()); await shot(f, "back"); await floors(f, "what came back"); await f.getByRole("button", { name: "Go on" }).click();
await tab(f, "Statements"); await f.locator("a.amb-row", { hasText: "Meridian Current" }).first().click(); await f.getByRole("button", { name: /m\.pdf/ }).click(); await f.getByRole("button", { name: "Save or share" }).waitFor(); { const [x] = await Promise.all([f.waitForEvent("download"), f.getByRole("button", { name: "Save or share" }).click()]); ok("a statement's PDF is back to the byte", readFileSync(await x.path(), "utf8") === "%PDF-1.4 invented"); }
await f.goto(U + "/#/settings/copies"); await f.getByText("Statement files").waitFor(); await shot(f, "copies"); await floors(f, "the copies"); await tab(f, "Accounts");
ok("every account is back", (await f.locator(".amb-lede__figure").first().textContent()).length > 5 && await f.getByText("Harbour Savings").isVisible() && await f.getByText("Travel wallet").isVisible());
await p.reload(); await p.locator("input").fill(words2.join(" ")); await p.getByRole("button", { name: "Unlock" }).click(); await p.getByText("older copy than this device has seen").waitFor(); await shot(p, "older"); await floors(p, "the older copy's warning");
await p.getByRole("button", { name: "I brought it back" }).click(); await p.getByText("older copy than").waitFor({ state: "detached" }); good++;

/* ---- the sign-in ends while it is open ---- */
await fresh.clearCookies(); await f.getByRole("button", { name: "Add an account" }).click(); await field(f, "Name").fill("After"); await f.locator("dialog button[type=submit]").click(); await f.getByText("Your sign-in has ended").waitFor(); good++;
await tally(good);
