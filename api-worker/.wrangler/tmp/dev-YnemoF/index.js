var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// index.js
var RATE_LIMITS = {
  // endpoint -> { limit, windowMs }
  currency: { limit: 30, windowMs: 6e4 },
  "url-check": { limit: 10, windowMs: 6e4 }
};
var rateLimitMap = /* @__PURE__ */ new Map();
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
__name(checkRateLimit, "checkRateLimit");
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json, "json");
var FALLBACK_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 149.5,
  EGP: 48.5,
  SAR: 3.75,
  AED: 3.67,
  CAD: 1.36,
  AUD: 1.52,
  CNY: 7.24,
  INR: 83.3,
  CHF: 0.88
};
async function handleCurrency(request, ip) {
  if (!checkRateLimit("currency", ip)) {
    return json({ error: "Too many requests. Please try again later." }, 429);
  }
  const params = new URL(request.url).searchParams;
  const from = (params.get("from") || "USD").toUpperCase();
  const to = (params.get("to") || "EUR").toUpperCase();
  try {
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
  }
  if (FALLBACK_RATES[from] && FALLBACK_RATES[to]) {
    const rate = FALLBACK_RATES[to] / FALLBACK_RATES[from];
    return json({ rate, source: "fallback" });
  }
  return json({ error: "Exchange rate unavailable for this currency pair." }, 200);
}
__name(handleCurrency, "handleCurrency");
function isPrivateIP(hostname) {
  if (hostname === "localhost" || hostname === "::1" || hostname === "127.0.0.1") return true;
  return /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+)$/.test(hostname);
}
__name(isPrivateIP, "isPrivateIP");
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
        headers: { "User-Agent": "ToolForAllBot/1.0" }
      });
    } catch {
      return {
        hops,
        error: "Could not reach this URL. Check that it's correct and publicly accessible.",
        timeMs: Date.now() - started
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
__name(followRedirects, "followRedirects");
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
__name(handleUrlCheck, "handleUrlCheck");
var index_default = {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown";
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed" }, 405);
    }
    if (pathname === "/api/currency") return handleCurrency(request, ip);
    if (pathname === "/api/url-check") return handleUrlCheck(request, ip);
    return json({ error: "Not found" }, 404);
  }
};

// ../../wr/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../wr/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-ra9Ncu/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = index_default;

// ../../wr/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-ra9Ncu/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
