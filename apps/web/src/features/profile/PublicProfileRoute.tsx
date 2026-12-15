"use client";

import { useCallback, useEffect, useState } from "react";
import { Auth } from "@/features/account/Account";
import { PublicProfileView } from "@/features/public-profile/PublicProfileDialog";
import { errorText, RequestError, request, type User } from "@/lib/http";
import { ProfilePageFrame, ProfileRouteState } from "./ProfilePageFrame";

type Status = "loading" | "ready" | "anonymous" | "error";

export function PublicProfileRoute({ userId }: { userId: string }) {
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const checkSession = useCallback(async (signal?: AbortSignal) => {
    setStatus("loading");
    setError("");
    try {
      await request<User>("/me", "GET", undefined, signal);
      if (!signal?.aborted) setStatus("ready");
    } catch (cause) {
      if (!signal?.aborted) {
        setStatus(cause instanceof RequestError && cause.status === 401 ? "anonymous" : "error");
        setError(errorText(cause));
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkSession(controller.signal);
    return () => controller.abort();
  }, [checkSession]);

  function handleLogin(user: User | null) {
    setAuthOpen(false);
    if (user) {
      setStatus("ready");
      setReloadKey((current) => current + 1);
    }
  }

  return (
    <ProfilePageFrame title="Профиль участника" description="Информация, которую владелец разрешил показывать.">
      {status === "loading" && <ProfileRouteState title="Открываем профиль" message="Проверяем доступ к странице." busy />}
      {status === "error" && <ProfileRouteState title="Не удалось проверить доступ" message={error} messageRole="alert" action={<button type="button" onClick={() => void checkSession()}>Повторить</button>} />}
      {status === "anonymous" && <ProfileRouteState title="Войдите, чтобы посмотреть профиль" message="Публичные профили доступны участникам с активной сессией." action={<button type="button" onClick={() => setAuthOpen(true)}>Войти</button>} />}
      {status === "ready" && <PublicProfileView key={`${userId}:${reloadKey}`} userId={userId} onLogin={() => setAuthOpen(true)} />}
      {authOpen && <Auth close={() => setAuthOpen(false)} onUser={handleLogin} />}
    </ProfilePageFrame>
  );
}
