const APP_CACHE = 'angebotstracker-app-v2';
const DATA_CACHE = 'angebotstracker-data-v2';
const IMG_CACHE = 'angebotstracker-img-v2';

const SHELL_FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(SHELL_FILES)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => ![APP_CACHE, DATA_CACHE, IMG_CACHE].includes(k))
          .map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Data endpoints (/api/bootstrap or data.json): Network-first with cache fallback for offline use
  if (url.pathname.endsWith('/api/bootstrap') || url.pathname.endsWith('/data.json')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            // Store under a clean query-free key so cache-busted requests overwrite cleanly
            const cleanUrl = `${url.origin}${url.pathname}`;
            caches.open(DATA_CACHE).then((cache) => cache.put(cleanUrl, clone));
          }
          return res;
        })
        .catch(async () => {
          const cleanUrl = `${url.origin}${url.pathname}`;
          const cached = await caches.match(cleanUrl);
          if (cached) return cached;
          throw new Error('Offline und noch kein Cache vorhanden');
        }),
    );
    return;
  }

  // Never cache other API calls
  if (url.pathname.includes('/api/')) return;

  // 2. Product thumbnails & retailer logos from CDNs: Cache-first
  if (
    url.hostname.includes('mg2de.b-cdn.net') ||
    url.hostname.includes('content-media.bonial.biz')
  ) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        try {
          const res = await fetch(request);
          if (res.ok || res.type === 'opaque') {
            cache.put(request, res.clone());
          }
          return res;
        } catch {
          return new Response('', { status: 404 });
        }
      }),
    );
    return;
  }

  // 3. Same-origin app shell & static bundles: Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => null);
        return cached || (await networkPromise) || (await cache.match('./index.html'));
      }),
    );
  }
});
