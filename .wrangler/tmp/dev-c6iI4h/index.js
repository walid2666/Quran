var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// relay/src/index.js
var APP = "https://walid2666.github.io";
var HOSTS = ["https://qurango.net/radio/", "https://backup.qurango.net/radio/"];
var seen = /* @__PURE__ */ new Map();
var KEEP = 2e4;
async function title(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 6e3);
  try {
    const r = await fetch(url, { headers: { "Icy-MetaData": "1" }, signal: stop.signal });
    const gap = +r.headers.get("icy-metaint");
    if (!r.ok || !gap || gap > 65536) return null;
    const box = new Uint8Array(gap + 1 + 255 * 16), rd = r.body.getReader();
    let n = 0, end = gap + 1;
    while (n < end) {
      const { value, done } = await rd.read();
      if (done) return null;
      const part = value.subarray(0, box.length - n);
      box.set(part, n);
      n += part.length;
      if (n > gap) end = gap + 1 + box[gap] * 16;
    }
    const m = new TextDecoder().decode(box.subarray(gap + 1, end)).match(/StreamTitle='([\s\S]*?)';/);
    return m ? m[1].trim() : "";
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
__name(title, "title");
var KEY = "d70dc8f712cca7ce3b14e7a28c24fd0b91ba14af76c417a0aa0da79a4a4a4122";
var NAME = /^(day|app|new|newapp|wk|wkapp|mo|[vx]-[a-z0-9]{2,12})$/;
var DAY = 864e5;
var Usage = class {
  static {
    __name(this, "Usage");
  }
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS c (d TEXT, k TEXT, n INTEGER, PRIMARY KEY (d, k)) WITHOUT ROWID");
  }
  async fetch(req) {
    const { d, k, from } = await req.json();
    if (from) return Response.json(this.sql.exec("SELECT d, k, n FROM c WHERE d >= ? ORDER BY d, k", from).toArray());
    const have = new Set(this.sql.exec("SELECT k FROM c WHERE d = ?", d).toArray().map((r) => r.k));
    for (const x of k) {
      if (!have.has(x) && have.size >= 200) continue;
      have.add(x);
      this.sql.exec("INSERT INTO c VALUES (?, ?, 1) ON CONFLICT (d, k) DO UPDATE SET n = n + 1", d, x);
    }
    return Response.json({ got: k.length });
  }
};
async function use(req, env, head) {
  const say = /* @__PURE__ */ __name((o2, status) => new Response(JSON.stringify(o2), { status, headers: head }), "say");
  const ask = /* @__PURE__ */ __name((o2) => env.USAGE.get(env.USAGE.idFromName("all")).fetch("https://usage/", { method: "POST", body: JSON.stringify(o2) }), "ask");
  const day = /* @__PURE__ */ __name((n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10), "day");
  if (req.method === "GET") {
    const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode((req.headers.get("authorization") || "").replace(/^Bearer /, "")));
    if ([...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, "0")).join("") !== KEY) return say({ err: "key" }, 403);
    const n = Math.min(400, Math.max(1, +new URL(req.url).searchParams.get("days") || 8));
    return say(await (await ask({ from: day(-n) })).json(), 200);
  }
  if (req.method !== "POST" || req.headers.get("origin") !== APP) return say({ err: "origin" }, 403);
  const text = await req.text();
  let o = null;
  try {
    o = text.length < 4e3 && JSON.parse(text);
  } catch (e) {
  }
  if (!o || !Array.isArray(o.k)) return say({ err: "body" }, 400);
  const k = [...new Set(o.k)].filter((x) => typeof x === "string" && NAME.test(x)).slice(0, 80);
  if (typeof o.d !== "string" || !/^\d{4}-\d\d-\d\d$/.test(o.d) || o.d < day(-31) || o.d > day(1) || !k.length) return say({ got: 0 }, 200);
  return say(await (await ask({ d: o.d, k })).json(), 200);
}
__name(use, "use");
var src_default = {
  async fetch(req, env) {
    const head = { "access-control-allow-origin": APP, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
    if (new URL(req.url).pathname === "/use") return use(req, env, head).catch(() => new Response('{"err":"busy"}', { status: 503, headers: head }));
    const m = new URL(req.url).pathname.match(/^\/now\/([\w-]{1,80})$/);
    if (req.method !== "GET" || !m) return new Response('{"ok":true}', { status: m ? 405 : 200, headers: head });
    const id = m[1], old = seen.get(id);
    let t = old && Date.now() - old.at < KEEP ? old.t : null;
    if (t === null) {
      for (const h of HOSTS) if ((t = await title(h + id)) !== null) break;
      if (t === null) return new Response('{"t":""}', { status: 502, headers: head });
      if (seen.size > 400) seen.clear();
      seen.set(id, { t, at: Date.now() });
    }
    return new Response(JSON.stringify({ t }), { headers: head });
  }
};

// ../../../tmp/w/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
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

// ../../../tmp/w/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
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

// .wrangler/tmp/bundle-cZmJUy/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// ../../../tmp/w/node_modules/wrangler/templates/middleware/common.ts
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

// .wrangler/tmp/bundle-cZmJUy/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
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
  Usage,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default,
  title
};
//# sourceMappingURL=index.js.map
