import { apiBase, getHubUrl, realtimeToken } from "@/lib/chat";

export function supportsPush() {
  return typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator
    && "PushManager" in window && "Notification" in window;
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const decoded = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "="));
  return Uint8Array.from(decoded, character => character.charCodeAt(0));
}

async function pushRequest(path: string, method: string, signal: AbortSignal, body?: unknown) {
  const token = await realtimeToken(signal);
  const response = await fetch(`${getHubUrl(apiBase)}/push/${path}`, {
    method, signal, credentials: "omit", cache: "no-store",
    headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error("Не удалось изменить push-настройки.");
  return response;
}

export async function enablePush(signal: AbortSignal) {
  if (!supportsPush()) throw new Error("Браузер не поддерживает push-уведомления.");
  // Запрос разрешения должен сохранять связь с нажатием пользователя в Safari.
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission === "denied") throw new Error("Уведомления заблокированы. Разрешите их в настройках сайта.");
  if (permission !== "granted") throw new Error("Разрешение на уведомления не выдано.");
  signal.throwIfAborted();
  const config = await (await pushRequest("config", "GET", signal)).json() as { publicKey: string | null };
  if (!config.publicKey) throw new Error("Push-уведомления на сервере не настроены.");
  const registration = await navigator.serviceWorker.register("/push-worker.js");
  await navigator.serviceWorker.ready;
  signal.throwIfAborted();
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.publicKey) });
  try {
    const keys = subscription.toJSON().keys;
    if (!keys?.p256dh || !keys.auth) throw new Error("Браузер не вернул ключи подписки.");
    await pushRequest("subscription", "PUT", signal, { endpoint: subscription.endpoint, ...keys });
  } catch (error) {
    if (!existing) {
      try {
        if (!await subscription.unsubscribe()) throw new Error("Не удалось удалить подписку.");
      } catch {
        throw new Error("Не удалось зарегистрировать подписку на сервере и удалить её в браузере. Повторите включение.");
      }
    }
    throw error;
  }
}

export async function disablePush(signal: AbortSignal) {
  const registration = await navigator.serviceWorker.getRegistration("/push-worker.js");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await pushRequest("subscription", "DELETE", signal, { endpoint: subscription.endpoint });
  if (!await subscription.unsubscribe()) throw new Error("Не удалось удалить подписку в браузере. Повторите отключение.");
}

export async function hasPushSubscription(signal: AbortSignal) {
  if (!supportsPush()) return false;
  const registration = await navigator.serviceWorker.getRegistration("/push-worker.js");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  const response = await pushRequest("status", "POST", signal, { endpoint: subscription.endpoint });
  const status: { enabled: boolean } = await response.json();
  return status.enabled === true;
}
