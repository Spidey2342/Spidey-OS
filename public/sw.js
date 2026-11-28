/*
 * Spidey OS service worker: displays Web Push notifications and opens the
 * related event or task when one is tapped. It does no caching or scheduling.
 *
 * Expected push payload (sent by supabase/functions):
 *   { "title": "...", "body": "...", "key": "event:abc:1x2y", "route": "event:abc" }
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Spidey OS";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      // The same key replaces rather than stacks, so a resend never shows twice.
      tag: data.key || undefined,
      renotify: false,
      icon: "/favicon.png",
      badge: "/favicon.png",
      data: { route: data.route || null },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = event.notification.data && event.notification.data.route;
  const target = new URL(route ? `/?open=${encodeURIComponent(route)}` : "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) {
        await existing.focus();
        if (route) existing.postMessage({ type: "spidey-open", route });
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});

// The server rotated or expired this subscription: tell open pages to re-register it.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      windows.forEach((w) => w.postMessage({ type: "spidey-resubscribe" }));
    })(),
  );
});
