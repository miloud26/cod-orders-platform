// KORVEX service worker: هيكل الواجهة فقط، لا بيانات طلبات أبدًا.
const CACHE = 'dorvilo-shell-v273';
const SHELL = ['/', '/login', '/overview', '/orders', '/index.html', '/landing.html', '/pricing', '/pricing.html', '/signup', '/signup.html', '/manifest.webmanifest', '/icon.svg', '/favicon.svg', '/favicon-light.svg?v=2', '/favicon-dark.svg?v=2', '/styles.css?v=104', '/brand.css?v=3', '/brand-dark.css?v=1', '/app.js?v=273'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return; // البيانات لا تُخزَّن أبدًا
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/index.html')));
    return;
  }
  if (/\.(js|css|svg|webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res;
    })));
  }
});
self.addEventListener('push', (e) => {
  let data = { title: 'KORVEX', body: '', url: '/overview' };
  try { data = { ...data, ...e.data.json() }; } catch { if (e.data) data.body = e.data.text(); }
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/favicon.svg', badge: '/favicon.svg', tag: data.tag || 'dorvilo', data: { url: data.url || '/overview' }, dir: 'rtl', lang: 'ar' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = e.notification.data?.url || '/overview';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate?.(target); return c.focus(); } }
    return clients.openWindow(target);
  }));
});
