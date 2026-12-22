import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Fully prerendered site: every page is built at deploy time and nothing revalidates,
// so the incremental cache reads the prerendered entries straight from the deployment's
// own Workers static assets (no R2, no KV, no queue, no tag cache).
//
// Cache interception then answers a cached route without invoking NextServer, which is
// what stops a repeat visit from paying the page render.
//
// Staleness across deploys: the entries live inside the deployment's static assets, so a
// new deploy replaces them atomically. There is no TTL to wait out and no cache key that
// could point at a previous build.
// https://opennext.js.org/cloudflare/caching (section "SSG site")
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
