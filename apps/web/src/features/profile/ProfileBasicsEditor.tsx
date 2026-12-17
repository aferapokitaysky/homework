import { useRef, useState, type FormEvent } from "react";
import { request, RequestError, errorText } from "@/lib/http";
import { ProfileBasicsSection } from "./ProfileBasicsSection";
import { profileAvatarUrl } from "./ProfileAvatar";
import styles from "./ProfileBasicsSection.module.css";

type EditorProps = {
  userId: string;
  initialBio: string;
  avatarUrl: string | null;
  onAvatarSaved: (url: string | null) => void;
  busy: boolean;
  saving: boolean;
  onBusyChange: (busy: boolean) => void;
  onUnauthorized: () => void;
};

async function saveAvatar(userId: string, file: File | null) {
  const path = "/me/profile/avatar";
  if (!file) {
    await request<void>(path, "DELETE");
    return null;
  }

  const form = new FormData();
  form.append("file", file);
  const response = await request<{ avatarUrl: string }>(path, "POST", form);
  const url = profileAvatarUrl(userId, response.avatarUrl);
  if (!url) throw new Error("Некорректный адрес аватара");
  // При замене фото сервер возвращает тот же путь.
  return `${url}?v=${Date.now()}`;
}

export function ProfileBasicsEditor({
  userId, initialBio, avatarUrl, onAvatarSaved, busy, saving, onBusyChange, onUnauthorized,
}: EditorProps) {
  const [bio, setBio] = useState(initialBio);
  const [savedBio, setSavedBio] = useState(initialBio);
  // undefined оставляет фото без изменений, null удаляет сохранённое фото.
  const [avatar, setAvatar] = useState<File | null>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const savingRef = useRef(false);
  const dirty = bio !== savedBio || avatar !== undefined;

  function resetFeedback() {
    setError("");
    setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || savingRef.current || !dirty) return;
    savingRef.current = true;
    resetFeedback();
    onBusyChange(true);
    let bioSaved = false;
    try {
      if (bio !== savedBio) {
        const result = await request<{ bio: string | null }>("/me/profile", "PATCH", { bio });
        if (result.bio !== null && typeof result.bio !== "string") throw new Error("Нет описания в ответе");
        setSavedBio(result.bio ?? "");
        setBio(result.bio ?? "");
        bioSaved = true;
      }
      if (avatar !== undefined) {
        onAvatarSaved(await saveAvatar(userId, avatar));
        setAvatar(undefined);
      }
      setSaved(true);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        onUnauthorized();
        return;
      }
      const photoFailed = bioSaved || bio === savedBio;
      const message = photoFailed && cause instanceof RequestError && [400, 413, 415].includes(cause.status)
        ? "Выберите другое фото в формате JPEG, PNG или WebP до 5 МБ."
        : errorText(cause);
      setError((bioSaved ? "Описание сохранено. Фото не обновлено. " : "") + message);
    } finally {
      savingRef.current = false;
      onBusyChange(false);
    }
  }

  return (
    <form className={styles.editor} onSubmit={save} aria-labelledby="profile-basics-title">
      <ProfileBasicsSection
        avatarUrl={avatarUrl}
        selectedFile={avatar}
        description={bio}
        isSaving={saving}
        disabled={busy}
        errorMessage={error}
        onDescriptionChange={(value) => { resetFeedback(); setBio(value); }}
        onAvatarChange={(file) => { resetFeedback(); setAvatar(file ?? (avatarUrl ? null : undefined)); }}
        onAvatarReset={() => { resetFeedback(); setAvatar(undefined); }}
      />
      <button className={styles.secondaryButton} disabled={busy || !dirty} type="submit">Сохранить фото и описание</button>
      {saved && <p role="status" className={styles.status}>Изменения сохранены</p>}
    </form>
  );
}
