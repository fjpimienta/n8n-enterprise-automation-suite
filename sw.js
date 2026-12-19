/*
 * Demo service worker (kill switch). It replaces the dashboard's real sw.js ONLY inside the demo artifact.
 * The app registers /sw.js on every page load, so this file must never move or refresh a client page:
 * it only deletes every cache and unregisters itself, and it has no fetch handler.
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.registration.unregister())
  );
});
