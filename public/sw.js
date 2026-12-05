/* jalanTerus — the ONE coordinated service worker (app shell cache + FCM Web push display).
   Caches only static build assets and brand icons. Never caches room data, API responses, tokens or audio. */
const CACHE = "jt-static-v2"; // bumped: activate deletes the v1 cache that held stale dev chunks
const STATIC = /^\/(_next\/static\/|brand\/|icons\/)/;
// Dev chunk URLs are not content-hashed, so cache-first would serve stale code (e.g. old env values) forever.
const DEV = self.location.hostname === "127.0.0.1" || self.location.hostname === "localhost";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (DEV || event.request.method !== "GET" || url.origin !== self.location.origin || !STATIC.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const res = await fetch(event.request);
    if (res.ok && res.type === "basic") cache.put(event.request, res.clone());
    return res;
  })());
});

// FCM data-only messages arrive as a push whose JSON body has a `data` object (set by the `sos` function).
// No precise coordinates or private tokens are ever included.
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const data = payload.data || {};
  if (data.type !== "sos" || !/^[A-Za-z0-9_-]{6,64}$/.test(data.roomId || "") || !/^[A-Za-z0-9-]{16,64}$/.test(data.incidentId || "")) return;
  event.waitUntil(self.registration.showNotification(data.title || "SOS in your convoy", {
    body: data.body || "A convoy member needs help. Tap to open.",
    icon: "/icons/brand-icon.png",
    badge: "/icons/brand-icon.png",
    tag: `sos-${data.incidentId}`, // one notification per incident, even if delivered twice
    renotify: false,
    requireInteraction: true,
    data: { url: `/room/${data.roomId}?sos=${data.incidentId}` },
  }));
});

// Opens the incident's CURRENT authorized state (the page re-checks sign-in and membership).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : "/", self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && "focus" in c) { await c.navigate(target).catch(() => undefined); return c.focus(); }
    }
    return self.clients.openWindow(target);
  })());
});
