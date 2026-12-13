/* TCG MTY service worker: instant static assets, cached card art and a friendly offline page.
 * Authenticated HTML and API responses are never cached (wallet balances, PINs and orders are private). */

const VERSION = "tcgmty-v5.1";
const STATIC_CACHE = `${VERSION}-static`;
const IMAGE_CACHE = `${VERSION}-images`;
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png", "/icons/apple-touch-icon.png"];
const IMAGE_HOSTS = ["cards.scryfall.io", "images.pokemontcg.io", "images.ygoprodeck.com", "optcgapi.com", "en.onepiece-cardgame.com", "lh3.googleusercontent.com"];
const MAX_IMAGES = 250;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // credentials: "omit" renders the offline shell signed-out, so no personal data is stored.
      await Promise.all(
        PRECACHE.map(async (url) => {
          const res = await fetch(url, { credentials: "omit", cache: "reload" });
          if (res.ok) await cache.put(url, res);
        }),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("tcgmty-") && !k.startsWith(VERSION)).map((k) => caches.delete(k)));
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(event, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(event.request);
  const network = fetch(event.request)
    .then(async (res) => {
      if (res.ok || res.type === "opaque") {
        await cache.put(event.request, res.clone());
        await trimCache(cacheName, MAX_IMAGES);
      }
      return res;
    })
    .catch(() => hit || Response.error());
  if (hit) {
    event.waitUntil(network);
    return hit;
  }
  return network;
}

async function networkFirstNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    return (await cache.match(OFFLINE_URL)) || new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(event));
    return;
  }

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/data/")) return;
    if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") {
      event.respondWith(cacheFirst(request, STATIC_CACHE));
    }
    return;
  }

  if (request.destination === "image" && IMAGE_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(event, IMAGE_CACHE));
  }
});
