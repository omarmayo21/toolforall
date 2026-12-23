/**
 * The two API endpoints the site actually needs, in a Worker with no Next in it.
 *
 * These used to be Next route handlers inside the main Worker. That Worker is a whole
 * Next server, so a cold /api call cost 200-600 ms of CPU against the free plan's 10 ms
 * per request - measured at 410 ms for /api/currency. Once the pages moved to static
 * assets, this was the only CPU the site had left, so it moved here.
 *
 * A zone route sends /api/* to this script instead of the main Worker (see
 * wrangler.jsonc), so a request never boots Next. Responses are byte-for-byte what the
 * Next handlers returned, because the browser code was not touched.
 *
 * /api/health was deleted rather than moved: nothing monitors it.
 */

const RATE_LIMITS = {
  // endpoint -> { limit, windowMs }
  currency: { limit: 30, windowMs: 60_000 },
  "url-check": { limit: 10, windowMs: 60_000 },
};

const rateLimitMap = new Map();

function checkRateLimit(bucket, ip) {
  const { limit, windowMs } = RATE_LIMITS[bucket];
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const record = rateLimitMap.get(key) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 0;
    record.resetTime = now + windowMs;
  }
  record.count++;
  rateLimitMap.set(key, record);
  return record.count <= limit;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const FALLBACK_RATES = {
  USD: 1, EUR: 0.92, GBP: 0.79, JPY: 149.5, EGP: 48.5, SAR: 3.75, AED: 3.67,
  CAD: 1.36, AUD: 1.52, CNY: 7.24, INR: 83.3, CHF: 0.88,
};

async function handleCurrency(request, ip) {
  if (!checkRateLimit("currency", ip)) {
    return json({ error: "Too many requests. Please try again later." }, 429);
  }

  const params = new URL(request.url).searchParams;
  const from = (params.get("from") || "USD").toUpperCase();
  const to = (params.get("to") || "EUR").toUpperCase();

  try {
    // The Next version asked for a one-hour revalidate. Keep that: same upstream call,
    // same cache window, so the rate does not change behaviour for the client.
    const upstream = `https://api.frankfurter.app/latest?from=${from}&to=${to}`;
    const cache = caches.default;
    const cacheKey = new Request(upstream, { method: "GET" });
    let res = await cache.match(cacheKey);
    if (!res) {
      res = await fetch(upstream);
      if (res.ok) {
        const toCache = new Response(res.clone().body, res);
        toCache.headers.set("cache-control", "public, max-age=3600");
        await cache.put(cacheKey, toCache);
      }
    }
    if (res.ok) {
      const data = await res.json();
      const rate = data?.rates?.[to];
      if (typeof rate === "number") return json({ rate, source: "frankfurter" });
    }
  } catch {
    // fall through to fallback rates
  }

  if (FALLBACK_RATES[from] && FALLBACK_RATES[to]) {
    const rate = FALLBACK_RATES[to] / FALLBACK_RATES[from];
    return json({ rate, source: "fallback" });
  }

  return json({ error: "Exchange rate unavailable for this currency pair." }, 200);
}

function isPrivateIP(hostname) {
  if (hostname === "localhost" || hostname === "::1" || hostname === "127.0.0.1") return true;
  return /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+)$/.test(hostname);
}

async function followRedirects(startUrl, maxHops = 10) {
  const hops = [];
  let current = startUrl;
  for (let i = 0; i < maxHops; i++) {
    try {
      const parsed = new URL(current);
      if (isPrivateIP(parsed.hostname)) {
        return { hops, error: "Access to internal networks is not permitted.", timeMs: 0 };
      }
    } catch {
      return { hops, error: "Invalid URL encountered in redirect chain.", timeMs: 0 };
    }

    let res;
    const started = Date.now();
    try {
      res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "ToolForAllBot/1.0" },
      });
    } catch {
      return {
        hops,
        error: "Could not reach this URL. Check that it's correct and publicly accessible.",
        timeMs: Date.now() - started,
      };
    }
    hops.push({ url: current, status: res.status, statusText: res.statusText || "" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    break;
  }
  return { hops, error: null };
}

async function handleUrlCheck(request, ip) {
  if (!checkRateLimit("url-check", ip)) {
    return json({ error: "Too many requests. Please try again later." }, 429);
  }

  const url = new URL(request.url).searchParams.get("url");
  if (!url) return json({ error: "Missing url parameter" }, 400);
  let normalized = url.trim();
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
  try {
    const parsed = new URL(normalized);
    if (isPrivateIP(parsed.hostname)) {
      return json({ error: "Access to internal networks is not permitted." }, 403);
    }
  } catch {
    return json({ error: "Invalid URL" }, 400);
  }
  const started = Date.now();
  const { hops, error } = await followRedirects(normalized);
  const timeMs = Date.now() - started;
  if (error) return json({ error, hops, timeMs }, 200);
  return json({ hops, timeMs, error: null });
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const ip =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for") ||
      request.headers.get("x-real-ip") ||
      "unknown";

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed" }, 405);
    }

    if (pathname === "/api/currency") return handleCurrency(request, ip);
    if (pathname === "/api/url-check") return handleUrlCheck(request, ip);

    return json({ error: "Not found" }, 404);
  },
};
