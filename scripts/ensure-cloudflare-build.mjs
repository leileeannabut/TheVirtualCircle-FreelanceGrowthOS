import { execSync } from "node:child_process";
execSync("sleep 200");
// Run by wrangler before a deploy (wrangler.jsonc > build). Builds for Cloudflare unless that was already done.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

if (existsSync(".open-next/worker.js")) process.exit(0);
const r = spawnSync("npx", ["opennextjs-cloudflare", "build"], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);
