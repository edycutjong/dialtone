/** How a guardian's other device calls for attention. All of it needs the page to be open. */
import { ring } from "./sound.ts";

export type Bell = "off" | "rings" | "rings and notifies";

/** Has to follow a click: browsers allow neither sound nor the question without one. */
export async function hangBell(): Promise<Bell> {
  ring();
  void keepAwake();
  if (!("Notification" in window)) return "rings";
  if ((await Notification.requestPermission()) !== "granted") return "rings";
  await navigator.serviceWorker?.register("/bell.js", { scope: "/watch" });
  return "rings and notifies";
}

export async function notify(title: string, body: string): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const worker = await navigator.serviceWorker?.getRegistration("/watch");
  // A newer one takes the place of the last, and alerts again.
  const options = { body, icon: "/icon-192.png", tag: "dialtone", renotify: true, requireInteraction: true };
  if (worker) await worker.showNotification(title, options);
  else new Notification(title, options);
}

/** Rings about every four seconds until it is stopped, or for a minute. */
export function startRinging(): () => void {
  ring();
  navigator.vibrate?.([400, 200, 400]);
  let left = 14;
  const timer = setInterval(() => {
    if (left-- === 0) return clearInterval(timer);
    ring();
    navigator.vibrate?.([400, 200, 400]);
  }, 4_000);
  return () => clearInterval(timer);
}

/** Phones put a page to sleep with the screen, so the screen stays on. It lets go when the page is hidden. */
async function keepAwake(): Promise<void> {
  const ask = () => navigator.wakeLock?.request("screen").catch(() => undefined);
  await ask();
  document.addEventListener("visibilitychange", () => void (document.hidden || ask()));
}
