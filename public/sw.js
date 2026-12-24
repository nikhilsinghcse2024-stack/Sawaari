/* Sawaari Service Worker — Safe App-Shell Caching (Free Tier Only)
 * NEVER caches Firestore, Firebase Auth, Google APIs, Brevo/OTP, /api/*, or POST requests.
 */

const CACHE_VERSION = 'v11';
const SHELL_CACHE = `sawaari-shell-${CACHE_VERSION}`;
const FONT_CACHE = `sawaari-fonts-${CACHE_VERSION}`;

const APP_SHELL_URLS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest?v=3',
  '/icons/icon-192.png?v=3',
  '/icons/icon-512.png?v=3',
  '/icons/icon-512-maskable.png?v=3',
  '/apple-touch-icon.png?v=3',
  '/favicon-32x32.png',
  '/favicon.ico',
  '/assets/aistudio/Logo_png_7868d7a5.png',
  '/assets/aistudio/Enhsfbrfergreger_f0fa18cc.png',
  '/assets/aistudio/Enhsfbrfergreger-Photoroom_6ce283d2.png',
  '/assets/aistudio/23-12-2026_23_11_512222222.png_d35f2f25_2K_1ab76757.png',
];

const NEVER_CACHE_HOSTS = [
  'firestore.googleapis.com',
  'firebase.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'www.googleapis.com',
  'apis.google.com',
  'accounts.google.com',
  'api.brevo.com',
  'sentry.io',
  'ingest.sentry.io',
  'tile.openstreetmap.org',
  'photon.komoot.io',
  'nominatim.openstreetmap.org',
  'overpass-api.de',
  'router.project-osrm.org',
];

function shouldBypassCache(request, url) {
  // Always bypass non-GET requests (POST, PATCH, DELETE, etc.)
  if (request.method !== 'GET') return true;
  // Bypass non-http(s) schemes (chrome-extension, etc.)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  // Always bypass backend API / OTP / auth endpoints
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return true;
  // Never cache Firestore, Firebase Auth, Google APIs, Brevo, Sentry, or live map tiles
  if (NEVER_CACHE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
    return true;
  }
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      // Cache each URL individually so one missing optional file never breaks installation
      await Promise.allSettled(
        APP_SHELL_URLS.map((u) => cache.add(new Request(u, { cache: 'reload' })))
      );
    })
  );
  // Note: intentionally NOT calling self.skipWaiting() here so the user gets
  // a safe "New version available. Tap to update" toast instead of mid-chat reload.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== FONT_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (shouldBypassCache(request, url)) {
    return; // Default browser network behavior
  }

  // 1. Navigation requests (HTML): Network-first so users never get stuck on a stale broken build
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedShell = await caches.match('/');
          if (cachedShell) return cachedShell;
          const offlinePage = await caches.match('/offline.html');
          return offlinePage || new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  // 2. Google Fonts: Cache-first for fast instant typography offline
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const fresh = await fetch(request);
          if (fresh && (fresh.status === 200 || fresh.type === 'opaque')) {
            cache.put(request, fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          return new Response('', { status: 504 });
        }
      })
    );
    return;
  }

  // 3. Same-origin static assets (JS, CSS, images, icons, manifest): Stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
