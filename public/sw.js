// App-shell cache. API calls always go to the network (live data is never served stale from here).
const VERSION = 'v5';
const SHELL = ['./', 'index.html', 'styles.css', 'js/app.js', 'js/core.js', 'js/charts.js', 'js/indicators.js', 'js/backtest.js',
  'js/views/watchlist.js', 'js/views/chart.js', 'js/views/scanner.js', 'js/views/alerts.js', 'js/views/portfolio.js', 'js/views/more.js',
  'js/views/market.js', 'js/views/report.js', 'js/views/paper.js', 'js/views/more-pages.js', 'js/ta-extra.js', 'js/structure.js', 'js/deep.js',
  'js/scalper.js', 'js/signal.js', 'js/options-math.js', 'js/news-sentiment.js', 'js/overlay.js', 'js/help.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Only handle our own app shell. Cross-origin requests (the chart library CDN) go straight to the network:
  // the worker's CSP (connect-src 'self') would otherwise block them.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Network first so deploys show up immediately; fall back to cache when offline.
  e.respondWith(
    fetch(e.request)
      .then((r) => { if (r.ok && url.origin === location.origin) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; })
      .catch(() => caches.match(e.request))
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))));
});
