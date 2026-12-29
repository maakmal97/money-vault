/* npm run dev: the vault on this machine, with invented data only, signed in as nobody real. */
import { start } from "./kit.mjs";
const w = await start({ port: 8799 });
console.log("open http://localhost:8799 with the cookie CF_Authorization=" + w.token);
