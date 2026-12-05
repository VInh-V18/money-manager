/* Thong bao day (Web Push). Nap vao service worker cua vite-plugin-pwa qua workbox.importScripts. */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Money Manager", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Money Manager", {
      body: data.body || "",
      icon: "/app-icon.svg",
      badge: "/app-icon.svg",
      tag: data.tag || undefined,
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // chi mo duong dan trong chinh app (khong theo URL la trong payload)
  let target = new URL("/", self.location.origin);
  try {
    const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
    if (url.origin === self.location.origin) target = url;
  } catch {
    /* giu "/" */
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        try {
          await client.focus();
          // navigate() chi chay voi trang do service worker nay dieu khien
          if ("navigate" in client) await client.navigate(target.href);
          return;
        } catch {
          break;
        }
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
