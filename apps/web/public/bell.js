// Brings the watching page back when its notification is pressed. Android shows
// a page's notifications only through a worker. This one keeps nothing, and it
// does not stand between the page and the network.
addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => open.find(({ url }) => url.includes("/watch"))?.focus()));
});
