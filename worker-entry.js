/**
 * Worker entry for the deployed site.
 *
 * Every page, the 404 page, sitemap, robots and the image routes are static assets, and
 * /api/* is handled by the toolforall-api Worker through a zone route. That leaves this
 * Worker with exactly one job: answer a request that matches no asset.
 *
 * It used to be OpenNext's entry, which meant a bot probing /wp-login.php booted a whole
 * Next server to render a not-found page: measured at 312 ms of CPU against the free
 * plan's 10 ms per request, and 404s are the most common thing a crawler or a scanner
 * asks for. The assets config asks Cloudflare to answer those itself
 * (not_found_handling: "404-page"), but on a Worker attached through a custom domain that
 * setting does not take effect - verified 15 of 15 cache-busted probes still reaching the
 * Worker after run_worker_first was removed - so this file does it instead.
 *
 * It imports nothing, so a cold isolate costs a millisecond rather than a Next boot.
 * /api/* is proxied to the api Worker as a safety net in case the zone route is ever
 * removed; normally the zone route answers first and this line never runs.
 */
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname.startsWith("/api/") && env.API) {
      return env.API.fetch(request);
    }

    // /404 is the emitted 404.html; asking for "/404.html" directly gets a 307 from the
    // asset handler, which strips the extension.
    const page = await env.ASSETS.fetch(new URL("/404", request.url));
    return new Response(page.body, {
      status: 404,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
      },
    });
  },
};
