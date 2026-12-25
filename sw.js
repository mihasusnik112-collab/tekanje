const CACHE_NAME = 'treadmill-pro-v84';
const ASSETS_TO_CACHE = [
  './index.html',
  './treadmill.html',
  './manifest.json',
  './icon.svg'
];

function isApiRequest(url) {
  const host = url.hostname;
  if (host === 'supabase.co' || host.endsWith('.supabase.co')) return true;
  if (host === 'generativelanguage.googleapis.com') return true;
  if (host === 'googleapis.com' || host.endsWith('.googleapis.com')) return true;
  if (url.searchParams.has('key') || url.searchParams.has('apikey')) return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : null)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  // Cross-origin zahteve (YouTube iframe API, embed, CDN) prepusti brskalniku.
  // Service worker fetch lahko spremeni Referer, piškotke ali visitor kontekst,
  // kar YouTube zavrne z napako 152/153 pri vgrajenem predvajalniku.
  if (url.origin !== self.location.origin) return;

  if (isApiRequest(url)) {
    event.respondWith(fetch(req));
    return;
  }

  const isHtml =
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/tekanje');
  const isSw = url.pathname.endsWith('/sw.js') || url.pathname.endsWith('sw.js');

  if (isHtml || isSw) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (isHtml && res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) => cached || caches.match('./index.html'))
        )
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
