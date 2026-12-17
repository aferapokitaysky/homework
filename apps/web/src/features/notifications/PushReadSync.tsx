"use client";

import { useEffect } from "react";
import { isGuid } from "@/lib/chat";
import { requestInbox } from "./inboxApi";

export function PushReadSync() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const lifetime = new AbortController();
    const markRead = (id: string) => {
      if (!isGuid(id)) return;
      void requestInbox(lifetime.signal, id).then(() => {
        if (!lifetime.signal.aborted) window.dispatchEvent(new Event("poruch:notification"));
      }).catch(() => {
        // Без действующей сессии запись остаётся непрочитанной на сервере.
      });
    };
    const url = new URL(window.location.href);
    const id = url.searchParams.get("readNotification");
    if (id) {
      url.searchParams.delete("readNotification");
      window.history.replaceState(null, "", url);
      markRead(id);
    }
    const receive = (event: MessageEvent) => {
      if (event.data?.type !== "poruch:read-notification" || typeof event.data.id !== "string" || !isGuid(event.data.id)) return;
      markRead(event.data.id);
    };
    navigator.serviceWorker.addEventListener("message", receive);
    return () => { lifetime.abort(); navigator.serviceWorker.removeEventListener("message", receive); };
  }, []);
  return null;
}
