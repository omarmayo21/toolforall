import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Default OpenNext Cloudflare config: no incremental cache, no R2 bucket.
// The site is fully prerendered at build time, so nothing here needs a cache.
export default defineCloudflareConfig({});
