const CACHE = "hplc-plotter-v100";
const PAGES = ["/", "/guide", "/updates"];
const STATIC = ["/favicon.svg", "/hplc.ico", "/og.png"];

async function cachePageAndAssets(cache, path) {
  const response = await fetch(path, { cache: "reload" });
  if (!response.ok) throw new Error(`Unable to cache ${path}`);
  await cache.put(path, response.clone());

  const html = await response.text();
  const assetUrls = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => new URL(match[1], self.location.origin))
    .filter((url) => url.origin === self.location.origin)
    .filter((url) => url.pathname.startsWith("/_next/") || /\.(?:css|js|woff2?|png|jpe?g|svg|ico)$/i.test(url.pathname));

  await Promise.allSettled(assetUrls.map((url) => cache.add(new Request(url.href, { cache: "reload" }))));
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(STATIC.map((path) => cache.add(path)));
    await Promise.allSettled(PAGES.map((path) => cachePageAndAssets(cache, path)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request);
        if (response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put(event.request, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(event.request, { ignoreSearch: true })) ||
          (await caches.match("/")) ||
          new Response("Offline page is unavailable", { status: 503 });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(event.request, { ignoreSearch: false });
    if (cached) {
      event.waitUntil(fetch(event.request).then(async (response) => {
        if (response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put(event.request, response.clone());
        }
      }).catch(() => undefined));
      return cached;
    }

    try {
      const response = await fetch(event.request);
      if (response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(event.request, response.clone());
      }
      return response;
    } catch {
      return new Response("Offline asset is unavailable", { status: 504 });
    }
  })());
});
