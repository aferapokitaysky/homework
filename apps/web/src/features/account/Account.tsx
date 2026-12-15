import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { base, errorText, RequestError, request, type User } from "@/lib/http";
import { categories } from "@/lib/events";
import { Dialog } from "../Dialog";
import { MyReviewHistory, PendingEventReviews } from "../reviews";
import { SocialRelationships } from "./SocialRelationships";
import { profileUpdatePayload } from "@/features/public-profile/publicProfile";
import { ProfileBasicsEditor } from "@/features/profile/ProfileBasicsEditor";
import { ProfileAvatar, profileAvatarUrl } from "@/features/profile/ProfileAvatar";
import { ProfileContactsSection, type ProfileContactsValue } from "@/features/profile/ProfileContactsSection";
import { profileContactsUpdatePayload } from "@/features/profile/profilePayload";
import styles from "./Account.module.css";

type AuthProps = { close: () => void; onUser: (user: User | null) => void };

export function isRegistrationPasswordValid(password: string): boolean {
  return password.length >= 12 && /(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password);
}

export function profileHistoryVisibilityPayload(
  displayName: string,
  interests: string[],
  showInterestsOnProfile: boolean,
  showEventHistoryOnProfile: boolean,
) {
  return { displayName, interests, showInterestsOnProfile, showEventHistoryOnProfile };
}

export function Auth({ close, onUser, initialError = "" }: AuthProps & { initialError?: string }) {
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

export function Profile({ user: _user, close, onUser: _onUser, onOpenPublicProfile: _onOpenPublicProfile }: { user: User; close: () => void; onUser: (user: User | null) => void; onOpenPublicProfile: (userId: string) => void; reviewRefreshKey?: number }) {
  const router = useRouter();
  const navigationStarted = useRef(false);
  useEffect(() => {
    if (navigationStarted.current) return;
    navigationStarted.current = true;
    close();
    router.push("/profile");
  }, [close, router]);
  return null;
}

export function ProfileView({ user, onUser, onOpenPublicProfile, reviewRefreshKey = 0 }: { user: User; onUser: (user: User | null) => void; onOpenPublicProfile: (userId: string) => void; reviewRefreshKey?: number }) {
  const [section, setSection] = useState<"profile" | "connections" | "reviews">("profile");
  const [displayName, setDisplayName] = useState(user.displayName);
  const [interests, setInterests] = useState<string[] | null>(null);
  const [showInterestsOnProfile, setShowInterestsOnProfile] = useState(false);
  const [showEventHistoryOnProfile, setShowEventHistoryOnProfile] = useState(false);
  const [savingBasics, setSavingBasics] = useState(false);
  const [initialBio, setInitialBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [profileContacts, setProfileContacts] = useState<ProfileContactsValue>({
    contactEmail: "",
    contactPhone: "",
    contactTelegram: "",
    showContactsToFriendsAndParticipants: false,
  });
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadProfile = useCallback(async (signal?: AbortSignal) => {
    setLoadError("");
    try {
      const profile = await request<{
        bio: string | null;
        avatarUrl: string | null;
        interests: string[];
        showInterestsOnProfile?: boolean;
        contactEmail?: string | null;
        phone?: string | null;
        telegram?: string | null;
        showContactsToFriendsAndParticipants?: boolean;
        showEventHistoryOnProfile?: boolean;
      }>("/me/profile", "GET", undefined, signal);
      if (signal?.aborted) return;
      setInitialBio(profile.bio ?? "");
      setAvatarUrl(profileAvatarUrl(user.id, profile.avatarUrl));
      setInterests(profile.interests);
      setShowInterestsOnProfile(profile.showInterestsOnProfile === true);
      setShowEventHistoryOnProfile(profile.showEventHistoryOnProfile === true);
      setProfileContacts({
        contactEmail: profile.contactEmail ?? "",
        contactPhone: profile.phone ?? "",
        contactTelegram: profile.telegram?.replace(/^@/, "") ?? "",
        showContactsToFriendsAndParticipants: profile.showContactsToFriendsAndParticipants === true,
      });
    } catch (cause) {
      if (!signal?.aborted) {
        if (cause instanceof RequestError && cause.status === 401) onUser(null);
        else setLoadError(errorText(cause));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [onUser, user.id]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || savingBasics || !interests) return;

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
      if (cause instanceof RequestError && cause.status === 401) onUser(null);
      else setSaveError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function saveContacts(contacts: ProfileContactsValue) {
    if (busy || savingBasics || !interests) return;
    setBusy(true);
    try {
      await request("/me/profile", "PATCH", profileContactsUpdatePayload({
        displayName: displayName.trim(),
        interests,
        showInterestsOnProfile,
      }, contacts));
      setProfileContacts(contacts);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) onUser(null);
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function updateEventHistoryVisibility(showEventHistory: boolean) {
    const nextDisplayName = displayName.trim();
    if (busy || savingBasics || loading || loadError || !interests || nextDisplayName.length < 2) {
      setSaveError("Сначала укажите имя и загрузите интересы профиля.");
      return;
    }
    setBusy(true);
    setSaveError("");
    setSaved(false);
    try {
      await request("/me/profile", "PATCH", profileHistoryVisibilityPayload(
        nextDisplayName,
        interests,
        showInterestsOnProfile,
        showEventHistory,
      ));
      setShowEventHistoryOnProfile(showEventHistory);
      setDisplayName(nextDisplayName);
      onUser({ ...user, displayName: nextDisplayName });
      setSaved(true);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) onUser(null);
      else setSaveError(errorText(cause));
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
    <div className={styles.profilePage}>
      <div className={styles.profile} aria-busy={loading || busy || savingBasics}>
        <section className={styles.identity} aria-label="Данные аккаунта">
          <ProfileAvatar className={styles.avatar} name={user.displayName} url={avatarUrl} />
          <div><strong>{displayName}</strong><span>{user.email}</span></div>
        </section>

        <nav className={styles.profileNav} aria-label="Разделы профиля">
          {([
            ["profile", "Профиль"],
            ["connections", "Связи"],
            ["reviews", "Оценить события"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)}>
              {label}
            </button>
          ))}
        </nav>

        {interests && !loadError && (
          <div className={styles.profileBasics} hidden={section !== "profile"}>
            <ProfileBasicsEditor
              key={user.id}
              userId={user.id}
              initialBio={initialBio}
              avatarUrl={avatarUrl}
              onAvatarSaved={setAvatarUrl}
              busy={busy || savingBasics}
              saving={savingBasics}
              onBusyChange={setSavingBasics}
              onUnauthorized={() => onUser(null)}
            />
          </div>
        )}
        {section === "profile" && <>
        <form className={styles.profileForm} onSubmit={saveProfile} aria-labelledby="profile-section-title">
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
              disabled={!interests || loading || busy || savingBasics}
            />
            <span><strong>Показывать интересы в профиле</strong><small>По умолчанию их видите только вы.</small></span>
          </label>

          {saveError && <p className={styles.error} role="alert">{saveError}</p>}
          {saved && <p className={styles.success} role="status">Изменения сохранены.</p>}
          <button className={styles.primary} type="submit" disabled={!interests || loading || busy || savingBasics}>
            {busy ? "Сохраняем…" : "Сохранить изменения"}
          </button>
        </form>
        <div className={styles.profileContactsSection} inert={savingBasics}>
          <ProfileContactsSection value={profileContacts} onSave={saveContacts} isSaving={busy || loading || !interests} />
        </div>
        <section className={styles.historySettings} aria-labelledby="profile-history-title">
          <div className={styles.sectionHeading}>
            <h3 id="profile-history-title">История мероприятий</h3>
            <p>Показываются только прошедшие публичные мероприятия, максимум 20. Приватные встречи не попадут в профиль.</p>
          </div>
          <label className={styles.visibility}>
            <input
              type="checkbox"
              name="showEventHistoryOnProfile"
              checked={showEventHistoryOnProfile}
              disabled={loading || busy || savingBasics || Boolean(loadError)}
              onChange={(event) => void updateEventHistoryVisibility(event.target.checked)}
            />
            <span><strong>Показывать историю в публичном профиле</strong><small>По умолчанию история скрыта.</small></span>
          </label>
        </section>
        </>}

        {section === "connections" && <SocialRelationships userId={user.id} onOpenProfile={onOpenPublicProfile} />}
        {section === "reviews" && <>
          <PendingEventReviews refreshKey={reviewRefreshKey} />
          <MyReviewHistory />
        </>}
        <footer className={styles.profileFooter}>
          {section !== "profile" && <button className={styles.signOut} type="button" onClick={() => setSection("profile")}>Настройки профиля</button>}
          <button className={styles.signOut} type="button" disabled={busy || savingBasics} onClick={() => void signOut()}>
            {busy ? "Подождите…" : "Выйти из аккаунта"}
          </button>
        </footer>
      </div>
      </div>
  );
}
