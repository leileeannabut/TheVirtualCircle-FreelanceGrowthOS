// Makes the Cloudflare build (.open-next/) when it is missing. Runs in two places:
//  - after "npm install" on Cloudflare's build machine only. The project there has no build command, and
//    "wrangler deploy" stops at once with "Could not find compiled Open Next config" when nothing was built;
//  - before a plain wrangler deploy (wrangler.jsonc > build).
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const afterInstall = process.argv.includes("--after-install");
if (afterInstall && !process.env.WORKERS_CI) process.exit(0); // a normal install builds nothing
if (existsSync(".open-next/worker.js")) process.exit(0);
const r = spawnSync("npx", ["opennextjs-cloudflare", "build"], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);
