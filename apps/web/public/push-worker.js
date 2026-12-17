self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.id !== "string" || typeof payload.body !== "string") return;
  const eventId = typeof payload.eventId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.eventId) ? payload.eventId : null;
  event.waitUntil(self.registration.showNotification("Поруч", {
    body: payload.body,
    tag: payload.id,
    data: { path: eventId ? `/events/${eventId}` : "/?notifications=1",
      notificationId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.id) ? payload.id : null },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const path = event.notification.data?.path;
    const eventPath = typeof path === "string" && /^\/events\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(path) ? path : null;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => {
      const url = new URL(client.url);
      return url.origin === self.location.origin && url.pathname === (eventPath ?? "/");
    });
    if (existing) {
      const id = event.notification.data?.notificationId;
      if (typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        existing.postMessage({ type: "poruch:read-notification", id });
      }
      if (eventPath) {
        return existing.focus();
      }
      existing.postMessage({ type: "poruch:open-notifications" });
      return existing.focus();
    }
    const id = event.notification.data?.notificationId;
    const destination = eventPath ?? "/?notifications=1";
    if (typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return self.clients.openWindow(`${destination}${destination.includes("?") ? "&" : "?"}readNotification=${id}`);
    }
    return self.clients.openWindow(destination);
  })());
});
