#!/usr/bin/env node
/**
 * Put every prerendered page at its route path inside the deployment's static assets.
 *
 * The site is fully prerendered, but before this step the only thing that could answer
 * a page URL was the Worker: the HTML lived inside OpenNext's incremental cache, not at
 * the route path, so the asset handler had nothing to serve and every page view ran the
 * Worker. On the Workers free plan that costs 10 ms of CPU per request, and a Next
 * render does not fit in 10 ms.
 *
 * After this step the asset handler answers a page view itself and the Worker is never
 * invoked for it (see the `assets` block in wrangler.jsonc). Unmatched paths get
 * 404.html, which is the prerendered not-found page, instead of a Worker render.
 *
 * The same applies to the routes Next already renders at build time into `<name>.body`:
 * sitemap, robots and the image routes. They are copied out as real assets too, so a
 * crawler asking for /sitemap.xml or a chat app unfurling a link does not pay for a
 * cold Worker start. Only /api/* still enters the Worker.
 *
 * Runs after `opennextjs-cloudflare build`; see the cf:* scripts in package.json.
 */
import { copyFile, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const from = path.join(root, ".next", "server", "app");
const to = path.join(root, ".open-next", "assets");

if (!(await stat(from).catch(() => null))) {
  console.error(`emit-static-html: no Next build output at ${from} - run the build first.`);
  process.exit(1);
}

// Build-time routes whose body Next writes next to the route, and the asset name each
// one is served as. The three image routes have no file extension, so the browser needs
// to be told the type: see the _headers file written below.
const STATIC_ROUTES = [
  { body: "sitemap.xml.body", asset: "sitemap.xml" },
  { body: "robots.txt.body", asset: "robots.txt" },
  { body: "icon.body", asset: "icon", contentType: "image/png" },
  { body: "opengraph-image.body", asset: "opengraph-image", contentType: "image/png" },
  { body: "twitter-image.body", asset: "twitter-image", contentType: "image/png" },
];

/** Every .html under dir, as paths relative to dir. */
async function htmlFiles(dir, prefix = "") {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = path.join(prefix, entry.name);
    if (entry.isDirectory()) out.push(...(await htmlFiles(path.join(dir, entry.name), rel)));
    else if (entry.name.endsWith(".html")) out.push(rel);
  }
  return out;
}

let pages = 0;
let notFound = false;

for (const rel of await htmlFiles(from)) {
  const base = path.basename(rel);
  // _not-found is served as the asset handler's 404 page; the rest of the "_" files are
  // Next internals (global error) that no URL should reach.
  if (base === "_not-found.html") {
    await copyFile(path.join(from, rel), path.join(to, "404.html"));
    notFound = true;
    continue;
  }
  if (base.startsWith("_")) continue;

  const dest = path.join(to, rel);
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(path.join(from, rel), dest);
  pages++;
}

if (!notFound) {
  console.error("emit-static-html: the build produced no _not-found.html, so unmatched paths would fall through to the Worker.");
  process.exit(1);
}

const headerRules = [];
for (const route of STATIC_ROUTES) {
  const source = path.join(from, route.body);
  if (!(await stat(source).catch(() => null))) {
    console.error(`emit-static-html: the build produced no ${route.body}. If that route stopped being prerendered it must go back into run_worker_first in wrangler.jsonc.`);
    process.exit(1);
  }
  await copyFile(source, path.join(to, route.asset));
  if (route.contentType) headerRules.push(`/${route.asset}\n  Content-Type: ${route.contentType}\n`);
}

if (headerRules.length) {
  await writeFile(path.join(to, "_headers"), headerRules.join("\n"));
}

console.log(`emit-static-html: ${pages} pages, 404.html and ${STATIC_ROUTES.length} prerendered routes written to ${path.relative(root, to)}`);
