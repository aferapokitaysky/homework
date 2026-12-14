import { useCallback, useEffect, useState, type FormEvent } from "react";
import { base, errorText, RequestError, request, type User } from "@/lib/http";
import { categories } from "@/lib/events";
import { Dialog } from "../Dialog";
import { PendingEventReviews } from "../reviews";
import { SocialRelationships } from "./SocialRelationships";
import { profileUpdatePayload } from "@/features/public-profile/publicProfile";

type Props = { close: () => void; onUser: (user: User | null) => void };

export function Auth({ close, onUser, initialError = "" }: Props & { initialError?: string }) {
  const [register, setRegister] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void request<{ google: boolean }>("/auth/providers", "GET", undefined, controller.signal)
      .then((providers) => setGoogleAvailable(providers.google))
      .catch(() => setGoogleAvailable(false));
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const credentials = {
      email: String(values.get("email") ?? "").trim(),
      password: String(values.get("password") ?? ""),
    };
    const payload = register
      ? { ...credentials, displayName: String(values.get("displayName") ?? "").trim() }
      : credentials;

    if (register && !/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(payload.password)) {
      setError("Добавьте цифру, заглавную и строчную латинские буквы.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const result = await request<{ user: User }>(register ? "/auth/register" : "/auth/login", "POST", payload);
      onUser(result.user);
    } catch (cause) {
      setError(cause instanceof RequestError && cause.status === 401
        ? "Неверный email или пароль."
        : errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  function switchMode() {
    setRegister((current) => !current);
    setError("");
  }

  return (
    <Dialog close={close} title={register ? "Создать аккаунт" : "Войти в Поруч"}>
      <div className="auth-intro">
        <span className="auth-kicker">ВАШ ГОРОД, ВАШИ ЛЮДИ</span>
        <p>{register ? "Создайте профиль, чтобы публиковать встречи и находить компанию." : "Войдите, чтобы сохранять события, общаться и создавать встречи."}</p>
      </div>

      {googleAvailable && (
        <a className="auth-google" href={`${base}/auth/google`}>
          <span className="google-mark" aria-hidden="true">G</span>
          Продолжить с Google
        </a>
      )}
      {googleAvailable && <div className="auth-divider"><span>или по email</span></div>}

      <form className="auth-form" onSubmit={submit}>
        {register && (
          <label htmlFor="auth-display-name">Имя в профиле
            <input id="auth-display-name" name="displayName" autoComplete="name" required minLength={2} maxLength={80} pattern=".*\S.*" />
          </label>
        )}
        <label htmlFor="auth-email">Email
          <input id="auth-email" name="email" type="email" autoComplete="email" maxLength={256} required />
        </label>
        <label htmlFor="auth-password">Пароль
          <input id="auth-password" name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 12 : 1} maxLength={128} required />
          {register && <small>От 12 символов, с цифрой и латинскими буквами обоих регистров.</small>}
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Подождите…" : register ? "Создать аккаунт" : "Войти"}
        </button>
      </form>

      <p className="auth-switch">
        {register ? "Уже зарегистрированы?" : "Впервые в Поруч?"}
        <button type="button" disabled={busy} onClick={switchMode}>{register ? "Войти" : "Создать аккаунт"}</button>
      </p>
    </Dialog>
  );
}

export function Profile({ user, close, onUser, onOpenPublicProfile, reviewRefreshKey }: Props & { user: User; onOpenPublicProfile: (userId: string) => void; reviewRefreshKey: number }) {
  const [interests, setInterests] = useState<string[] | null>(null);
  const [showInterestsOnProfile, setShowInterestsOnProfile] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadProfile = useCallback(async () => {
    setError("");
    try {
      const profile = await request<{ interests: string[]; showInterestsOnProfile?: boolean }>("/me/profile");
      setInterests(profile.interests);
      setShowInterestsOnProfile(profile.showInterestsOnProfile === true);
    } catch (cause) {
      setError(errorText(cause));
    }
  }, []);

  useEffect(() => { void loadProfile(); }, []);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !interests) return;

    const displayName = String(new FormData(event.currentTarget).get("displayName") ?? "").trim();
    if (displayName.length < 2) {
      setError("Введите имя из двух или более символов.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await request("/me/profile", "PATCH", profileUpdatePayload(displayName, interests, showInterestsOnProfile));
      onUser({ ...user, displayName });
      setError("Изменения сохранены.");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/auth/logout", "POST");
      onUser(null);
    } catch (cause) {
      setError(errorText(cause));
      setBusy(false);
    }
  }

  return (
    <Dialog close={close} title="Профиль">
      <div className="profile-summary">
        <span className="profile-avatar" aria-hidden="true">{user.displayName.trim().charAt(0).toLocaleUpperCase("ru-RU")}</span>
        <div><strong>{user.displayName}</strong><span>{user.email}</span></div>
      </div>

      <PendingEventReviews refreshKey={reviewRefreshKey} />

      <form className="stack profile-form" onSubmit={saveProfile}>
        <label htmlFor="profile-display-name">Имя в профиле
          <input id="profile-display-name" name="displayName" required minLength={2} maxLength={80} defaultValue={user.displayName} />
        </label>
        <fieldset>
          <legend>Интересы для рекомендаций</legend>
          {interests ? (
            <div className="choices">
              {Object.entries(categories).map(([code, label]) => (
                <label key={code}>
                  <input
                    type="checkbox"
                    checked={interests.includes(code)}
                    onChange={(event) => setInterests((current) => current
                      ? event.target.checked ? [...current, code] : current.filter((interest) => interest !== code)
                      : current)}
                  />
                  {label}
                </label>
              ))}
            </div>
          ) : (
            <div className="profile-interests-state" role="status">
              <span>{error || "Загружаем интересы…"}</span>
              {error && <button className="textbtn" type="button" onClick={() => void loadProfile()}>Повторить</button>}
            </div>
          )}
        </fieldset>
        <label className="profile-visibility-setting">
          <input
            type="checkbox"
            checked={showInterestsOnProfile}
            onChange={(event) => setShowInterestsOnProfile(event.target.checked)}
            disabled={!interests || busy}
          />
          <span><strong>Показывать интересы</strong><small>Они скрыты в публичном профиле, пока вы не включите этот параметр.</small></span>
        </label>
        {error && <p className={error === "Изменения сохранены." ? "form-message" : "error"} role="status">{error}</p>}
        <button className="primary" type="submit" disabled={!interests || busy}>{busy ? "Сохраняем…" : "Сохранить профиль"}</button>
      </form>

      <SocialRelationships userId={user.id} onOpenProfile={onOpenPublicProfile} />
      <button className="profile-signout" type="button" disabled={busy} onClick={() => void signOut()}>{busy ? "Подождите…" : "Выйти из аккаунта"}</button>
    </Dialog>
  );
}
