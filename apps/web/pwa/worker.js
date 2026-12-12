// release and files are injected by the Web build. Images use the game's IndexedDB cache.
const prefix = 'xianxia-web-';
const current = prefix + release;
const previous = async () => (await caches.keys()).filter(k => k.startsWith(prefix) && k !== current);

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(current);
  try {
    for (const [path, expected] of Object.entries(files)) {
      const cached = path !== '/index.html' && await caches.match(path);
      const response = cached || await fetch(path === '/index.html' ? '/' : path, { cache: 'no-store', credentials: 'omit' });
      if (!response.ok || response.redirected) throw Error(path);
      const bytes = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
      const digest = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
      if (digest !== expected) throw Error(path);
      await cache.put(path, response);
    }
  } catch (error) {
    await caches.delete(current);
    throw error;
  }
})()));

self.addEventListener('message', event => {
  if (event.data === 'apply') event.waitUntil(self.skipWaiting());
  if (event.data === 'version') event.ports[0]?.postMessage(release);
});

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of (await previous()).slice(0, -1)) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname)) {
    event.respondWith((async () => {
      const fallback = url.searchParams.has('previous') && (await previous()).at(-1);
      return (fallback && await caches.match('/index.html', { cacheName: fallback })) ||
        await caches.match('/index.html', { cacheName: current }) || fetch(request);
    })());
  } else if (/^\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(url.pathname) && !url.search) {
    event.respondWith(caches.match(request).then(hit => hit || fetch(request)));
  }
});
