/**
 * DamKoto's service worker.
 *
 * The shopper is often standing in a kacha bazar with one bar of signal, or
 * with none at all. The two things they need while they are there are the
 * prices and the shopping list — so those two have to work offline.
 *
 * The strategy is split by what the data costs to be wrong:
 *
 *   - `/data/prices.json` is **network-first**. The prices change twice a
 *     day, and a stale price is worse than an old price the shopper can see
 *     the age of. The network is tried first, and the cached copy is only
 *     used when the network is gone.
 *   - Static assets are **cache-first**. The app shell does not change
 *     between releases in a way that matters to a shopper in a market, and
 *     serving it from the cache is the difference between the app opening
 *     instantly and the shopper watching a spinner.
 */

const VERSION = 'v3';
const STATIC_CACHE = `damkoto-static-${VERSION}`;
const DATA_CACHE = `damkoto-data-${VERSION}`;

/** The app shell — the files needed to boot the app. */
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/cards/today-bazar-dor.png',
];

/** The price snapshot. Network-first, because a stale price is a lie. */
const DATA_URLS = ['/data/prices.json'];

/**
 * Install: warm the static cache.
 *
 * A single failed asset must not abort the whole install — if the icon is
 * missing the app should still work offline.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.allSettled(STATIC_ASSETS.map((url) => cache.add(url))),
      )
      .then(() => self.skipWaiting()),
  );
});

/**
 * Activate: drop the caches of previous versions.
 *
 * The old caches are not deleted until the new worker has activated, so a
 * running page never finds its assets missing mid-update.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== DATA_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/**
 * Fetch: route the request by what it is.
 */
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Only GETs are cached; a POST is a report being submitted and must
  // always reach the network.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Same-origin only — a cross-origin request is not ours to cache.
  if (url.origin !== self.location.origin) return;

  // Never cache the API. A live price lookup must be live.
  if (url.pathname.startsWith('/api/')) return;

  // The price snapshot: network-first, cache fallback.
  if (DATA_URLS.includes(url.pathname)) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  // Navigations: serve the app shell so a deep link works offline.
  if (request.mode === 'navigate') {
    event.respondWith(navigationHandler(request));
    return;
  }

  // Everything else — hashed assets, images, fonts: cache-first.
  event.respondWith(cacheFirst(request));
});

/**
 * Network-first, with the cache as the fallback.
 *
 * The response is put in the cache as it comes back, so the next offline
 * load is the freshest copy the device ever held.
 */
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;

    // Nothing cached and no network — the shopper still gets a page rather
    // than the browser's dinosaur.
    const shell = await caches.match('/index.html');
    if (shell) return shell;
    throw err;
  }
}

/**
 * Cache-first for static assets.
 *
 * On a miss the asset is fetched and cached, so the second visit is fast.
 */
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    // A failed asset request must not break the page it was on.
    const shell = await caches.match('/index.html');
    if (request.mode === 'navigate' && shell) return shell;
    throw err;
  }
}

/**
 * Navigations.
 *
 * A deep link like `/price/soybean-oil-5l` is not a file on disk — the
 * static pre-rendered HTML is, but a request for it may not have been
 * cached. The app shell is served and the client router takes over from the
 * URL, which is why deep links work offline.
 */
async function navigationHandler(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
      return response;
    }
    throw new Error('navigation response was not ok');
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    const shell = await caches.match('/index.html');
    if (shell) return shell;
    throw new Error('offline and no cached shell');
  }
}

/**
 * Ask the page to refresh when a new worker takes over.
 */
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
