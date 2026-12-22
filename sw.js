// SAT BIOMASA: guarda la interfaz para abrirla sin cobertura. Los datos (/api) nunca se guardan aquí.
const CACHE = 'satb-v3';
const SHELL = ['/', '/manifest.json', '/icon.svg', '/fonts/archivo.woff2', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/privacidad.html'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Primero la red (siempre la última versión); si no hay cobertura, la copia guardada.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});

// Avisos en el móvil: enseña el aviso y, al tocarlo, abre la app donde toca.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.titulo || 'SAT BIOMASA', { body: d.texto || '', icon: '/icon-192.png', badge: '/icon-192.png', lang: 'es', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async cs => {
    const c = cs.find(x => new URL(x.url).pathname === '/');
    if (!c) return self.clients.openWindow(url);
    await c.focus(); c.postMessage({ abrir: url });
  }));
});
