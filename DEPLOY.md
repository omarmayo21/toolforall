# Deploying toolforall

The site is prerendered Next.js output served as static assets, with two Workers doing the
only work that cannot be static. Read this before changing how it deploys, because the
obvious "just put it back behind the Worker" move reintroduces the CPU kills this
structure exists to avoid.

## Why it is shaped like this

Cloudflare's Workers free plan gives a request 10 ms of CPU. The OpenNext Worker is a whole
Next server, so anything that entered it and did real work was 30-600 ms of CPU: page
renders, 404 renders (312 ms), and cold API calls (410 ms for `/api/currency`). Cloudflare
emailed about 100+ CPU-limit kills in 24 hours.

Measured before and after (per-request `cpuTime` from `wrangler tail` and
`workersInvocationsAdaptive`):

| Request | Before | Now |
| --- | --- | --- |
| Page view | 3-9 ms, more when cold | static asset, not metered |
| 404 (bot probe) | 23-372 ms | 0-1 ms |
| `/api/currency` | 410 ms cold | 1-2 ms |
| `/api/url-check` | 200-400 ms cold | 1-2 ms |
| Requests/hour into the Next Worker | ~1,996 | ~0 |

## What runs what

- **Pages, the 404 page, `sitemap.xml`, `robots.txt`, `icon`, `opengraph-image`,
  `twitter-image`** are files in `.open-next/assets`, written there by
  `scripts/emit-static-html.mjs` after the build. The asset handler answers them and the
  Worker is never invoked. They must stay that way: moving any of them back behind the
  Worker reintroduces the 10 ms CPU kills.
- **`/api/*`** is a zone route to the `toolforall-api` Worker (`api-worker/`), a 5 KB script
  with no Next in it.
- **The `toolforall` Worker** (`worker-entry.js`, 0.57 KiB of upload) only answers a request
  that matches no asset: it returns the prerendered 404 from the `ASSETS` binding, and it
  proxies `/api/*` to the `toolforall-api` service binding as a safety net. There is no Next
  server in it any more.

## Deploy, in this order

1. `npm run api:deploy` — the API Worker first. Its zone route sends `/api/*` here.
2. `npm run cf:deploy` — builds, emits the static pages, deploys the main Worker.
3. Smoke-test both hostnames before calling it done:

   ```
   curl -s "https://www.toolsforall.cloud/api/currency?from=USD&to=EUR"
   curl -s "https://www.toolsforall.cloud/api/url-check?url=https://example.com"
   curl -s "https://toolsforall.cloud/api/currency?from=USD&to=EUR"
   curl -s "https://toolsforall.cloud/api/url-check?url=https://example.com"
   ```

   Each must return JSON. Also check a page, the 404 page and one image:

   ```
   curl -sI "https://www.toolsforall.cloud/" | head -1
   curl -s -o /dev/null -w '%{http_code}\n' "https://www.toolsforall.cloud/no-such-page"
   curl -sI "https://www.toolsforall.cloud/icon" | grep -i content-type
   ```

The order matters. Once the main Worker is rebuilt the Next route handlers are gone, so if
`/api/*` is not already being served by `toolforall-api`, the currency converter and the
redirect checker stop working while every page keeps working.

Keep the previous main build available until the smoke test passes.

## Two things that surprised us, so they do not surprise you

- **`not_found_handling: "404-page"` does not work on this Worker.** It is set in
  `wrangler.jsonc` and it is ignored: 15 of 15 cache-busted probes for unmatched paths still
  reached the Worker, with and without `run_worker_first`. `/404.html` is deployed and serves
  fine as an asset at `/404`, so the asset layer is alive; it is the not-found case that a
  custom-domain Worker does not get. That is why `worker-entry.js` answers 404s itself. If
  Cloudflare ever fixes it, the entry can go back to returning a plain response.
- **A full build needs memory headroom.** On a 1.9 GB machine the build is SIGKILLed inside
  Next's build worker. These two flags made it complete:

  ```ts
  experimental: {
    webpackMemoryOptimizations: true,
    staticGenerationMaxConcurrency: 1,
  }
  ```

  They were used locally and are **not** committed, because they cost build time and are not
  needed on a machine with normal memory. Add them to `next.config.ts` only if a build is
  being OOM-killed.

## If something breaks

Each Worker rolls back on its own:

```
npx wrangler rollback --name toolforall
npx wrangler rollback --name toolforall-api
```

- Rolling back `toolforall` to a build from before 2026-12-23 restores the OpenNext entry,
  which serves pages through the Worker again (correct, but back to the CPU cost).
- Rolling back `toolforall-api` only affects `/api/*`.

## If `toolforall-api` is deleted or its route is removed

- The zone route stops matching, so `/api/*` falls to the main Worker's `API` service
  binding. If the Worker itself is gone, that call fails and `/api/currency` and
  `/api/url-check` return an error. The Next route handlers no longer exist to fall back to.
- Every page, the 404 page, sitemap, robots and the images keep working: they are assets.

So: deploy `toolforall-api` first, and never delete it while the main Worker references it.

## Adding a dynamic route later

The main Worker no longer runs the Next server. A new route that needs to render on demand
does not work as-is: it would 404 from the entry. Either make it prerenderable so it becomes
an asset, or add it to `toolforall-api` the way `/api/currency` is.
