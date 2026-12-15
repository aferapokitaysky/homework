import { useCallback, useEffect, useState, type FormEvent } from "react";
import { base, errorText, RequestError, request, type User } from "@/lib/http";
import { categories } from "@/lib/events";
import { Dialog } from "../Dialog";
import { PendingEventReviews } from "../reviews";
import { SocialRelationships } from "./SocialRelationships";
import { profileUpdatePayload } from "@/features/public-profile/publicProfile";
import styles from "./Account.module.css";

type Props = { close: () => void; onUser: (user: User | null) => void };

export function isRegistrationPasswordValid(password: string): boolean {
  return password.length >= 12 && /(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password);
}

export function Auth({ close, onUser, initialError = "" }: Props & { initialError?: string }) {
  const [register, setRegister] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void request<{ google: boolean }>("/auth/providers", "GET", undefined, controller.signal)
      .then((providers) => setGoogleAvailable(providers.google))
      .catch(() => setGoogleAvailable(false))
      .finally(() => {
        if (!controller.signal.aborted) setProvidersLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const values = new FormData(event.currentTarget);
    const credentials = {
      email: String(values.get("email") ?? "").trim(),
      password: String(values.get("password") ?? ""),
    };
    const payload = register
      ? { ...credentials, displayName: String(values.get("displayName") ?? "").trim() }
      : credentials;

    if (register && !isRegistrationPasswordValid(payload.password)) {
      setError("Пароль должен содержать цифру, строчную и заглавную латинские буквы.");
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
    <Dialog close={close} title={register ? "Создать аккаунт" : "Войти"}>
      <div className={styles.auth} aria-busy={busy}>
        <div className={styles.intro}>
          <p>{register
            ? "Создайте аккаунт, чтобы присоединяться к встречам и создавать свои."
            : "Войдите, чтобы сохранять события и договариваться о встречах."}</p>
        </div>

        {googleAvailable && (
          <a className={styles.google} href={`${base}/auth/google`}>
            <span className={styles.googleMark} aria-hidden="true">G</span>
            Продолжить с Google
          </a>
        )}
        {providersLoading && <p className={styles.providerStatus} role="status">Проверяем способы входа…</p>}
        {googleAvailable && <div className={styles.divider}><span>или по email</span></div>}

        <form className={styles.authForm} onSubmit={submit}>
          {register && (
            <label className={styles.field} htmlFor="auth-display-name">
              Имя в профиле
              <input id="auth-display-name" name="displayName" autoComplete="name" required minLength={2} maxLength={80} pattern=".*\S.*" />
            </label>
          )}
          <label className={styles.field} htmlFor="auth-email">
            Email
            <input id="auth-email" name="email" type="email" autoComplete="email" maxLength={256} required />
          </label>
          <label className={styles.field} htmlFor="auth-password">
            Пароль
            <input id="auth-password" name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 12 : 1} maxLength={128} required aria-describedby={register ? "auth-password-hint" : undefined} />
            {register && <small id="auth-password-hint">Не короче 12 символов; нужны цифра и латинские буквы обоих регистров.</small>}
          </label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.primary} type="submit" disabled={busy}>
            {busy ? "Проверяем данные…" : register ? "Создать аккаунт" : "Войти"}
          </button>
        </form>

        <p className={styles.switchMode}>
          {register ? "Уже есть аккаунт?" : "Впервые здесь?"}
          <button type="button" disabled={busy} onClick={switchMode}>{register ? "Войти" : "Создать аккаунт"}</button>
        </p>
      </div>
    </Dialog>
  );
}

export function Profile({ user, close, onUser, onOpenPublicProfile, reviewRefreshKey = 0 }: Props & { user: User; onOpenPublicProfile: (userId: string) => void; reviewRefreshKey?: number }) {
  const [section, setSection] = useState<"profile" | "connections" | "reviews">("profile");
  const [displayName, setDisplayName] = useState(user.displayName);
  const [interests, setInterests] = useState<string[] | null>(null);
  const [showInterestsOnProfile, setShowInterestsOnProfile] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadProfile = useCallback(async (signal?: AbortSignal) => {
    setLoadError("");
    try {
      const profile = await request<{ interests: string[]; showInterestsOnProfile?: boolean }>("/me/profile", "GET", undefined, signal);
      if (signal?.aborted) return;
      setInterests(profile.interests);
      setShowInterestsOnProfile(profile.showInterestsOnProfile === true);
    } catch (cause) {
      if (!signal?.aborted) setLoadError(errorText(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !interests) return;

    const nextDisplayName = displayName.trim();
    if (nextDisplayName.length < 2) {
      setSaveError("Введите имя из двух или более символов.");
      setSaved(false);
      return;
    }

    setBusy(true);
    setSaveError("");
    setSaved(false);
    try {
      await request("/me/profile", "PATCH", profileUpdatePayload(nextDisplayName, interests, showInterestsOnProfile));
      setDisplayName(nextDisplayName);
      onUser({ ...user, displayName: nextDisplayName });
      setSaved(true);
    } catch (cause) {
      setSaveError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setSaveError("");
    setSaved(false);
    try {
      await request("/auth/logout", "POST");
      onUser(null);
    } catch (cause) {
      setSaveError(errorText(cause));
      setBusy(false);
    }
  }

  return (
    <Dialog close={close} title="Ваш аккаунт">
      <div className={styles.profile} aria-busy={loading || busy}>
        <section className={styles.identity} aria-label="Данные аккаунта">
          <span className={styles.avatar} aria-hidden="true">{user.displayName.trim().charAt(0).toLocaleUpperCase("ru-RU")}</span>
          <div><strong>{displayName}</strong><span>{user.email}</span></div>
        </section>

        <nav className={styles.profileNav} aria-label="Разделы профиля">
          {([
            ["profile", "Профиль"],
            ["connections", "Связи"],
            ["reviews", "Оценить события"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}>
              {label}
            </button>
          ))}
        </nav>

        {section === "profile" && <form className={styles.profileForm} onSubmit={saveProfile} aria-labelledby="profile-section-title">
          <div className={styles.sectionHeading}>
            <h3 id="profile-section-title">Личные данные</h3>
            <p>Имя видно другим участникам. Email используется для входа и остаётся приватным.</p>
          </div>

          <label className={styles.field} htmlFor="profile-display-name">
            Имя в профиле
            <input
              id="profile-display-name"
              name="displayName"
              required
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(event) => {
                setDisplayName(event.target.value);
                setSaved(false);
                setSaveError("");
              }}
            />
          </label>

          <fieldset className={styles.interestFieldset}>
            <legend>Интересы для рекомендаций</legend>
            {loading ? <p className={styles.state} role="status">Загружаем интересы…</p>
              : loadError ? <div className={styles.loadError}><p role="alert">{loadError}</p><button type="button" className={styles.textButton} onClick={() => { setLoading(true); void loadProfile(); }}>Повторить</button></div>
                : interests ? <div className={styles.interests}>
                  {Object.entries(categories).map(([code, label]) => (
                    <label key={code}>
                      <input
                        type="checkbox"
                        checked={interests.includes(code)}
                        onChange={(event) => {
                          setInterests((current) => current
                            ? event.target.checked ? [...current, code] : current.filter((interest) => interest !== code)
                            : current);
                          setSaved(false);
                          setSaveError("");
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div> : <p className={styles.state}>Не удалось загрузить интересы.</p>}
          </fieldset>

          <label className={styles.visibility}>
            <input
              type="checkbox"
              checked={showInterestsOnProfile}
              onChange={(event) => {
                setShowInterestsOnProfile(event.target.checked);
                setSaved(false);
                setSaveError("");
              }}
              disabled={!interests || loading || busy}
            />
            <span><strong>Показывать интересы в профиле</strong><small>По умолчанию их видите только вы.</small></span>
          </label>

          {saveError && <p className={styles.error} role="alert">{saveError}</p>}
          {saved && <p className={styles.success} role="status">Изменения сохранены.</p>}
          <button className={styles.primary} type="submit" disabled={!interests || loading || busy}>
            {busy ? "Сохраняем…" : "Сохранить изменения"}
          </button>
        </form>}

        {section === "connections" && <SocialRelationships userId={user.id} onOpenProfile={onOpenPublicProfile} />}
        {section === "reviews" && <PendingEventReviews refreshKey={reviewRefreshKey} />}
        <footer className={styles.profileFooter}>
          {section !== "profile" && <button className={styles.signOut} type="button" onClick={() => setSection("profile")}>Настройки профиля</button>}
          <button className={styles.signOut} type="button" disabled={busy} onClick={() => void signOut()}>
            {busy ? "Подождите…" : "Выйти из аккаунта"}
          </button>
        </footer>
      </div>
    </Dialog>
  );
}
