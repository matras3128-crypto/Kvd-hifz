/* ============================================================
   public/hifz-cache.js  —  офлайн-кэш оболочки
   Положить рядом с index.html в папку public/.
   API, realtime и авторизацию не трогает никогда.
   ============================================================ */
const VERSION = "hifz-shell-v1";
const STATIC = "hifz-static-v1";
const FONTS = "hifz-fonts-v1";

const SHELL = ["/", "/index.html", "/manifest.json"];
const OPTIONAL = ["/badge-bronze.png", "/badge-silver.png", "/badge-gold.png"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: "reload" }))));
    await Promise.allSettled(OPTIONAL.map((u) => c.add(u).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = [VERSION, STATIC, FONTS];
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const BYPASS = /\/rest\/v1\/|\/realtime\/|\/auth\/v1\/|\/functions\/v1\/|\/storage\/v1\//;

async function netFirst(req, fallbackKey) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const res = await fetch(req, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res && res.ok) {
      const c = await caches.open(VERSION);
      c.put(fallbackKey, res.clone());
    }
    return res;
  } catch (e) {
    clearTimeout(timer);
    const c = await caches.open(VERSION);
    return (await c.match(fallbackKey)) || (await c.match("/index.html")) || Response.error();
  }
}

async function staleWhile(req, bucket) {
  const c = await caches.open(bucket);
  const hit = await c.match(req);
  const net = fetch(req).then((res) => {
    if (res && res.ok) c.put(req, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await net) || Response.error();
}

async function cacheFirst(req, bucket) {
  const c = await caches.open(bucket);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone());
    return res;
  } catch (e) {
    return Response.error();
  }
}

self.addEventListener("fetch", (req) => {
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (BYPASS.test(url.pathname)) return;
  if (req.headers.get("cache") === "no-store") return;

  if (req.mode === "navigate") {
    req.respondWith(netFirst(req, "/index.html"));
    return;
  }
  if (url.hostname === "fonts.googleapis.com") {
    req.respondWith(staleWhile(req, FONTS));
    return;
  }
  if (url.hostname === "fonts.gstatic.com") {
    req.respondWith(cacheFirst(req, FONTS));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (/\.(png|jpe?g|svg|webp|avif|gif|ico|woff2?|css|js)$/i.test(url.pathname)) {
    req.respondWith(staleWhile(req, STATIC));
  }
});

self.addEventListener("message", (e) => {
  if (e.data === "hifz-purge") {
    e.waitUntil(caches.delete(VERSION).then(() => caches.open(VERSION)));
  }
});
