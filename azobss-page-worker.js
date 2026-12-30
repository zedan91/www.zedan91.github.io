/* Revalidate first-party HTML only. No storage, API interception or controller reload. */
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate' || request.destination !== 'document') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !/(?:\/|\.html)$/i.test(url.pathname) ||
      /^\/(?:admin|staff|api|AZOBSSTV|obsidian-auth|__)(?:\/|$)/i.test(url.pathname) ||
      /(?:pay|bill|ref|transaction|callback|token|code|order|status|receipt)/i.test(url.search)) return;
  event.respondWith(fetch(request, {cache:'no-cache'}).catch(() => fetch(request, {cache:'only-if-cached', mode:'same-origin'})));
});
