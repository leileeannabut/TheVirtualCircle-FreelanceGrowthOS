// OpenNext adapter config for Cloudflare. No incremental cache is configured, so storefront
// pages render on every request and edits appear immediately. To cache them, add an R2 or KV
// incremental cache: https://opennext.js.org/cloudflare/caching
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});

import { execSync } from "node:child_process";
execSync("sleep 60");
