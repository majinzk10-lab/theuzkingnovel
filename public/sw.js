const CACHE = "theuzkingnovel-v1";

self.addEventListener("install", (e) => {
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(clients.claim());
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);

  // Arquivos estáticos do site: cache primeiro (são versionados).
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
            return res;
          }),
      ),
    );
    return;
  }

  // Páginas e imagens: rede primeiro; sem rede, usa o que foi baixado
  // (ignora ?v=original/traduzido para achar a página baixada).
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const hit =
          (await caches.match(e.request)) ||
          (await caches.match(e.request, { ignoreSearch: true }));
        if (hit) return hit;
        if (e.request.mode === "navigate") {
          const home = await caches.match("/");
          if (home) return home;
        }
        throw new Error("offline");
      }),
  );
});
