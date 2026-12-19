import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { disablePush, hasPushSubscription } from "@/features/notifications/pushSettings";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Eye, EyeOff, UserRound, UsersRound, Star } from "lucide-react";
import { base, errorText, RequestError, request, type User } from "@/lib/http";
import { categories } from "@/lib/events";
import { Dialog } from "../Dialog";
import { AnimatedIllustration } from "../AnimatedIllustration";
import { MyReviewHistory, PendingEventReviews } from "../reviews";
import { SocialRelationships } from "./SocialRelationships";
import { profileUpdatePayload } from "@/features/public-profile/publicProfile";
import { ProfileBasicsEditor } from "@/features/profile/ProfileBasicsEditor";
import { ProfileAvatar, profileAvatarUrl } from "@/features/profile/ProfileAvatar";
import { ProfileContactsSection, type ProfileContactsValue } from "@/features/profile/ProfileContactsSection";
import privacyStyles from "@/features/profile/ProfileContactsSection.module.css";
import { profileContactsUpdatePayload } from "@/features/profile/profilePayload";
import styles from "./Account.module.css";

type AuthProps = { close: () => void; onUser: (user: User | null) => void };

export function isRegistrationPasswordValid(password: string): boolean {
  return password.length >= 12 && /(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password);
}

export function profileHistoryVisibilityPayload(
  showEventHistoryOnProfile: boolean,
) {
  return { showEventHistoryOnProfile };
}

export function Auth({ close, onUser, initialError = "" }: AuthProps & { initialError?: string }) {
  const [register, setRegister] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const passwordField = useRef<HTMLInputElement>(null);
  const [passwordError, setPasswordError] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);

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
    if (submitting.current) return;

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
      setPasswordError(true);
      passwordField.current?.focus();
      return;
    }

    setPasswordError(false);
    submitting.current = true;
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
      submitting.current = false;
      setBusy(false);
    }
  }

  function switchMode() {
    setRegister((current) => !current);
    setError("");
    setPasswordError(false);
    setPasswordVisible(false);
  }

  return (
    <Dialog close={close} closeDisabled={busy} title={register ? "Создать аккаунт" : "Войти"}>
      <div className={styles.auth} aria-busy={busy}>
        <aside className={styles.authVisual}>
          <div className={styles.authArtwork} aria-hidden="true">
            <AnimatedIllustration
              src={`/brand/mascots/cutouts/atlas-04/${register ? "friends-greeting.png" : "friends-party.png"}`}
              alt="" width={register ? 323 : 314} height={register ? 250 : 233} priority
            />
          </div>
          <p className={styles.authKicker}>События рядом</p>
          <p className={styles.authMessage}>{register
            ? "Создавайте встречи и находите компанию в своём городе."
            : "Сохраняйте события и договаривайтесь о встречах."}</p>
        </aside>

        <div className={styles.authBody}>
          {googleAvailable && (
            <a className={styles.google} href={`${base}/auth/google`}>
              <svg className={styles.googleMark} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z" />
                <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z" />
                <path fill="#FBBC05" d="M12.6 27.7a12 12 0 0 1 0-7.4V15H5.8a20 20 0 0 0 0 18l6.8-5.3Z" />
                <path fill="#EA4335" d="M24 11.9c3 0 5.7 1 7.8 3.1l5.9-5.9C34.1 5.8 29.5 4 24 4A20 20 0 0 0 5.8 15l6.8 5.3c1.6-4.8 6.1-8.4 11.4-8.4Z" />
              </svg>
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
            <div className={styles.field}>
              <label htmlFor="auth-password">Пароль</label>
              <span className={styles.passwordControl}>
                <input ref={passwordField} id="auth-password" name="password" type={passwordVisible ? "text" : "password"} autoComplete={register ? "new-password" : "current-password"} minLength={register ? 12 : 1} maxLength={128} required aria-invalid={passwordError || undefined} aria-describedby={register ? `auth-password-hint${passwordError ? " auth-password-error" : ""}` : undefined} onChange={() => { if (passwordError) { setPasswordError(false); setError(""); } }} />
                <button type="button" aria-label={passwordVisible ? "Скрыть пароль" : "Показать пароль"} aria-pressed={passwordVisible} onClick={() => setPasswordVisible(visible => !visible)}>
                  {passwordVisible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                </button>
              </span>
              {register && <small id="auth-password-hint">Не короче 12 символов; нужны цифра и латинские буквы обоих регистров.</small>}
            </div>
            {error && <p id={passwordError ? "auth-password-error" : undefined} className={styles.error} role="alert">{error}</p>}
            <button className={styles.primary} type="submit" disabled={busy}>
              {busy ? "Проверяем данные…" : register ? "Создать аккаунт" : "Войти"}
            </button>
          </form>

          <p className={styles.switchMode}>
            {register ? "Уже есть аккаунт?" : "Впервые здесь?"}
            <button type="button" disabled={busy} onClick={switchMode}>{register ? "Войти" : "Создать аккаунт"}</button>
          </p>
        </div>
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
  const [pushSignOutWarning, setPushSignOutWarning] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const profileOperation = useRef(false);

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
    if (busy || savingBasics || !interests || profileOperation.current) return;

    const nextDisplayName = displayName.trim();
    if (nextDisplayName.length < 2) {
      setSaveError("Введите имя из двух или более символов.");
      setSaved(false);
      return;
    }

    profileOperation.current = true;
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
      profileOperation.current = false;
      setBusy(false);
    }
  }

  async function saveContacts(contacts: ProfileContactsValue) {
    if (busy || savingBasics || profileOperation.current) throw new Error("Дождитесь завершения сохранения.");
    profileOperation.current = true;
    setBusy(true);
    try {
      await request("/me/profile", "PATCH", profileContactsUpdatePayload(contacts));
      setProfileContacts(contacts);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) onUser(null);
      throw cause;
    } finally {
      profileOperation.current = false;
      setBusy(false);
    }
  }

  async function updateEventHistoryVisibility(showEventHistory: boolean) {
    if (busy || savingBasics || loading || loadError || profileOperation.current) return;
    profileOperation.current = true;
    setBusy(true);
    setSaveError("");
    setSaved(false);
    try {
      await request("/me/profile", "PATCH", profileHistoryVisibilityPayload(
        showEventHistory,
      ));
      setShowEventHistoryOnProfile(showEventHistory);
      setSaved(true);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) onUser(null);
      else setSaveError(errorText(cause));
    } finally {
      profileOperation.current = false;
      setBusy(false);
    }
  }

  async function signOut(skipPush = false) {
    if (busy || savingBasics || profileOperation.current) return;
    profileOperation.current = true;
    setBusy(true);
    setPushSignOutWarning(false);
    setSaveError("");
    setSaved(false);
    try {
      if (!skipPush) {
        try {
          const signal = new AbortController().signal;
          if (await hasPushSubscription(signal)) await disablePush(signal);
        } catch {
          setPushSignOutWarning(true);
          return;
        }
      }
      await request("/auth/logout", "POST");
      onUser(null);
    } catch (cause) {
      setSaveError(errorText(cause));
    } finally {
      profileOperation.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={styles.profilePage}>
      <div className={styles.profile} aria-busy={loading || busy || savingBasics}>
        <section className={styles.identity} aria-label="Данные аккаунта">
          <ProfileAvatar className={styles.avatar} name={user.displayName} url={avatarUrl} />
          <div><span className={styles.identityLabel}>Ваш аккаунт</span><strong>{displayName}</strong><span>{user.email}</span></div>
          <span className={styles.identityMascot} aria-hidden="true">
            <Image src="/brand/mascots/cutouts/atlas-04/friends-hug.png" alt="" width={247} height={196} />
          </span>
        </section>

        <div className={styles.profileWorkspace}>
          <nav className={styles.profileNav} aria-label="Разделы профиля">
            {([
              ["profile", "Профиль", UserRound],
              ["connections", "Связи", UsersRound],
              ["reviews", "Оценить события", Star],
            ] as const).map(([id, label, SectionIcon]) => (
              <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)}>
                <SectionIcon size={18} aria-hidden="true" />{label}
              </button>
            ))}
          </nav>

          <div className={styles.profileMain}>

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

          <fieldset className={`${styles.interestFieldset} ${styles.profileNameFieldset}`}>
            <legend>Имя в профиле</legend>
            <label className={styles.field} htmlFor="profile-display-name">
              Имя, которое увидят участники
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
          </fieldset>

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

          <label className={privacyStyles.privacyChoice}>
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
            <span className={privacyStyles.checkboxMark} aria-hidden="true" />
            <span className={privacyStyles.privacyText}><strong>Показывать интересы в профиле</strong><span>По умолчанию их видите только вы.</span></span>
          </label>

          {saveError && section === "profile" && <p className={styles.error} role="alert">{saveError}</p>}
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
          <label className={privacyStyles.privacyChoice}>
            <input
              type="checkbox"
              name="showEventHistoryOnProfile"
              checked={showEventHistoryOnProfile}
              disabled={loading || busy || savingBasics || Boolean(loadError)}
              onChange={(event) => void updateEventHistoryVisibility(event.target.checked)}
            />
            <span className={privacyStyles.checkboxMark} aria-hidden="true" />
            <span className={privacyStyles.privacyText}><strong>Показывать историю в публичном профиле</strong><span>По умолчанию история скрыта.</span></span>
          </label>
        </section>
        </>}

          {section === "connections" && <SocialRelationships userId={user.id} onOpenProfile={onOpenPublicProfile} />}
          {section === "reviews" && <>
            <PendingEventReviews refreshKey={reviewRefreshKey} />
            <MyReviewHistory />
          </>}
          </div>
        </div>
        <footer className={styles.profileFooter}>
          {saveError && section !== "profile" && <p className={styles.error} role="alert">{saveError}</p>}
          {pushSignOutWarning && <p className={styles.error} role="alert">Не удалось отключить push. Уведомления могут остаться на этом устройстве.</p>}
          {pushSignOutWarning && <button className={`${styles.profileAction} ${styles.profileActionDanger}`} type="button" disabled={busy || savingBasics} onClick={() => void signOut(true)}>Выйти без отключения push</button>}
          {section !== "profile" && <button className={`${styles.profileAction} ${styles.profileActionSecondary}`} type="button" onClick={() => setSection("profile")}>Настройки профиля</button>}
          <button className={`${styles.profileAction} ${styles.profileActionDanger}`} type="button" disabled={busy || savingBasics} onClick={() => void signOut()}>
            {busy ? "Подождите…" : "Выйти из аккаунта"}
          </button>
        </footer>
      </div>
      </div>
  );
}
