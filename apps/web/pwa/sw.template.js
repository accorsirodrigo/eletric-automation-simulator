/* QuadroLab — service worker (gerado no build a partir de apps/web/pwa/sw.template.js; não editar dist/sw.js).
 * Pré-cache do app inteiro (arquivos com hash do Vite + public/) para funcionar offline depois da 1ª visita.
 * Versão nova: instala em paralelo e espera; a página mostra "Nova versão disponível — Recarregar"
 * e manda SKIP_WAITING. Só trata GET da mesma origem dentro do escopo (o WebSocket do bridge nem passa por aqui). */
const VERSION = '__QUADROLAB_VERSION__';
const PRECACHE = __QUADROLAB_PRECACHE__;
const PREFIX = 'quadrolab-';
const CACHE = PREFIX + VERSION;
const SCOPE = self.registration.scope;
const INDEX = new URL('index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((path) => new Request(new URL(path, SCOPE).href, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      // 1ª visita: passa a controlar a página já aberta (offline sem precisar recarregar)
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;

  // navegação (inclui ?storage=… e #hmi/#plc=…): o index.html desta versão
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match(INDEX, { cacheName: CACHE }).then((hit) => hit || fetch(req)),
    );
    return;
  }

  // arquivos: cache primeiro; o que não estiver no pré-cache vai para a rede e é guardado
  event.respondWith(
    caches.match(req, { cacheName: CACHE }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
