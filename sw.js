const CACHE_NAME = 'gyna-tracker-v2'; // بدل v1
const RUNTIME_CACHE = 'gyna-tracker-runtime-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon.svg'
];

const EXTERNAL_PREWARM = [
  'https://cdn.tailwindcss.com',
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700&display=swap'
];

const CACHEABLE_EXTERNAL_HOSTS = [
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

// Install: Precache core app shell & pre-warm external CDN/Font assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const coreCache = await caches.open(CORE_CACHE);
      await coreCache.addAll(CORE_ASSETS);

      const runtimeCache = await caches.open(RUNTIME_CACHE);
      await Promise.allSettled(
        EXTERNAL_PREWARM.map(async (url) => {
          try {
            const req = new Request(url, { mode: 'no-cors' });
            const res = await fetch(req);
            if (res && (res.ok || res.type === 'opaque')) {
              await runtimeCache.put(url, res);
            }
          } catch (_) {
            // Ignore offline pre-warm failures; runtime fetch will handle them
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

// Activate: Clean up outdated caches and take control immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CORE_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

// Fetch: Cache-First for CDN/Fonts, Stale-While-Revalidate for local assets
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Navigation requests (HTML pages)
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cached = await caches.match('./index.html');
        const networkPromise = fetch(request)
          .then(async (res) => {
            if (res && res.ok) {
              const cache = await caches.open(CORE_CACHE);
              cache.put('./index.html', res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        return (await networkPromise) || new Response('Offline', { status: 503 });
      })()
    );
    return;
  }

  // 2. External CDN & Google Fonts (Cache First + background update)
  if (CACHEABLE_EXTERNAL_HOSTS.includes(url.hostname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        const cached = await cache.match(request, { ignoreVary: true });

        const networkFetch = fetch(request)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }
        const netRes = await networkFetch;
        return netRes || new Response('', { status: 504 });
      })()
    );
    return;
  }

  // 3. Same-origin local assets (Stale-While-Revalidate)
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CORE_CACHE);
        const cached = await cache.match(request);

        const networkFetch = fetch(request)
          .then((res) => {
            if (res && res.ok) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }
        return (await networkFetch) || new Response('Offline', { status: 503 });
      })()
    );
  }
});
