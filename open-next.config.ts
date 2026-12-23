import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache.
//
// The site is fully prerendered and every page is now served from the deployment's own
// static assets (scripts/emit-static-html.mjs copies each page to its route path, and
// wrangler.jsonc sends only /api/*, sitemap, robots and the image routes to the Worker).
// Nothing reads a page cache: a page view never reaches the Worker, and the Worker's
// remaining routes do not touch prerendered pages.
//
// Leaving the static-assets incremental cache wired in only added upload weight - it
// shipped a second copy of every page inside the assets directory - so it is gone.
export default defineCloudflareConfig({});
