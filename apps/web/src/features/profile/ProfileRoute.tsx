"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Auth, ProfileView } from "@/features/account/Account";
import { errorText, RequestError, request, type User } from "@/lib/http";
import { ProfilePageFrame, ProfileRouteState } from "./ProfilePageFrame";
import { publicProfileHref } from "./profileNavigation";

type Status = "loading" | "ready" | "anonymous" | "error";

export function ProfileRoute() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);

  const loadUser = useCallback(async (signal?: AbortSignal) => {
    setStatus("loading");
    setError("");
    try {
      const currentUser = await request<User>("/me", "GET", undefined, signal);
      if (!signal?.aborted) {
        setUser(currentUser);
        setStatus("ready");
      }
    } catch (cause) {
      if (!signal?.aborted) {
        setUser(null);
        setStatus(cause instanceof RequestError && cause.status === 401 ? "anonymous" : "error");
        setError(errorText(cause));
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadUser(controller.signal);
    return () => controller.abort();
  }, [loadUser]);

  const handleUser = useCallback((nextUser: User | null) => {
    setUser(nextUser);
    setStatus(nextUser ? "ready" : "anonymous");
    setAuthOpen(false);
  }, []);

  return (
    <ProfilePageFrame title="Ваш профиль" description="Настройки аккаунта, связи и отзывы после встреч.">
      {status === "loading" && <ProfileRouteState title="Загружаем профиль" message="Проверяем вход в аккаунт." busy />}
      {status === "error" && <ProfileRouteState title="Профиль не загрузился" message={error} messageRole="alert" action={<button type="button" onClick={() => void loadUser()}>Повторить</button>} />}
      {status === "anonymous" && <ProfileRouteState title="Войдите в аккаунт" message="Профиль и личные настройки доступны после входа." action={<button type="button" onClick={() => setAuthOpen(true)}>Войти</button>} />}
      {status === "ready" && user && <ProfileView user={user} onUser={handleUser} onOpenPublicProfile={(userId) => router.push(publicProfileHref(userId))} />}
      {authOpen && <Auth close={() => setAuthOpen(false)} onUser={handleUser} />}
    </ProfilePageFrame>
  );
}
