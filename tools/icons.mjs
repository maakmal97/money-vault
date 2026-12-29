#!/usr/bin/env node
/* icons.mjs: the app's icon files. Ambient draws every app's icon from one recipe (ambient-ds, scripts/app-icons.mjs), so nothing is drawn
 * here: this asks it for Money Vault's at the sizes this app carries, into src/app. Run by hand when Ambient's recipe changes; it needs the
 * global Playwright, as Ambient's own looks do.
 *
 *   AMBIENT_DS=<a checkout of ambient-ds> node tools/icons.mjs        ../ambient-ds where it is not set */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL("..", import.meta.url)), DS = resolve(process.env.AMBIENT_DS || resolve(HERE, "..", "ambient-ds"));
execFileSync("node", [resolve(DS, "scripts", "app-icons.mjs"), "--png", "vault", resolve(HERE, "src", "app"), "icon-512=512", "icon-192=192", "apple-touch-icon=180", "favicon-tab=64t"], { stdio: "inherit" });
