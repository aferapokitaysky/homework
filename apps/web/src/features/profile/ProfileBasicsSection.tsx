"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./ProfileBasicsSection.module.css";

export const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PROFILE_DESCRIPTION_LENGTH = 280;

const acceptedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

type ProfileBasicsSectionProps = {
  avatarUrl?: string | null;
  selectedFile?: File | null;
  description: string;
  isSaving?: boolean;
  disabled?: boolean;
  errorMessage?: string;
  onAvatarChange: (file: File | null) => void;
  onAvatarReset?: () => void;
  onDescriptionChange: (description: string) => void;
};

export function validateProfileImage(file: File): string | null {
  if (!acceptedImageTypes.has(file.type)) {
    return "Выберите изображение в формате JPEG, PNG или WebP.";
  }

  if (file.size === 0) {
    return "Файл пустой. Выберите другое изображение.";
  }

  if (file.size > MAX_PROFILE_IMAGE_BYTES) {
    return "Размер изображения должен быть не больше 5 МБ.";
  }

  return null;
}

export function ProfileBasicsSection({
  avatarUrl,
  selectedFile,
  description,
  isSaving = false,
  disabled = isSaving,
  errorMessage = "",
  onAvatarChange,
  onAvatarReset,
  onDescriptionChange,
}: ProfileBasicsSectionProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [fileError, setFileError] = useState("");

  useEffect(() => {
    if (!selectedFile) {
      setPreview(null);
      return;
    }

    const url = URL.createObjectURL(selectedFile);
    setPreview({ file: selectedFile, url });

    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  let visibleAvatarUrl: string | null;
  if (selectedFile) {
    visibleAvatarUrl = preview?.file === selectedFile ? preview.url : null;
  } else {
    visibleAvatarUrl = selectedFile === null ? null : avatarUrl ?? null;
  }
  const descriptionHelp = ["profile-description-help", errorMessage ? "profile-basics-error" : ""]
    .filter(Boolean)
    .join(" ");

  function selectImage(file: File | undefined) {
    if (!file) return;

    const validationError = validateProfileImage(file);
    if (validationError) {
      setFileError(validationError);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setFileError("");
    if (inputRef.current) inputRef.current.value = "";
    onAvatarChange(file);
  }

  function removeImage() {
    setFileError("");
    if (inputRef.current) inputRef.current.value = "";
    onAvatarChange(null);
  }

  return (
    <section className={styles.section} aria-labelledby="profile-basics-title" aria-busy={isSaving}>
      <div className={styles.heading}>
        <h2 id="profile-basics-title">Фото и описание</h2>
        <p>Эти данные видны на странице профиля.</p>
      </div>

      <div className={styles.content}>
        <div className={styles.photoColumn}>
          <div className={styles.avatar}>
            {visibleAvatarUrl ? (
              // Локальный Blob URL для preview не должен проходить через image optimizer.
              // eslint-disable-next-line @next/next/no-img-element
              <img className={styles.avatarImage} src={visibleAvatarUrl} alt="Фото профиля" />
            ) : (
              <svg className={styles.avatarPlaceholder} viewBox="0 0 48 48" aria-hidden="true">
                <circle cx="24" cy="17" r="8" />
                <path d="M9 41c1.4-8.1 6.8-12 15-12s13.6 3.9 15 12" />
              </svg>
            )}
          </div>

          <input
            ref={inputRef}
            className={styles.fileInput}
            type="file"
            disabled={disabled}
            accept="image/jpeg,image/png,image/webp"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => selectImage(event.currentTarget.files?.[0])}
          />
          <div className={styles.photoActions}>
            <button
              className={styles.secondaryButton}
              type="button"
              disabled={disabled}
              aria-describedby={["profile-avatar-help", fileError ? "profile-avatar-error" : ""].filter(Boolean).join(" ")}
              onClick={() => inputRef.current?.click()}
            >
              {visibleAvatarUrl ? "Заменить фото" : "Выбрать фото"}
            </button>
            {selectedFile && onAvatarReset ? (
              <button className={styles.textButton} type="button" disabled={disabled} onClick={() => {
                setFileError("");
                if (inputRef.current) inputRef.current.value = "";
                onAvatarReset();
              }}>Отменить выбор</button>
            ) : visibleAvatarUrl && (
              <button className={styles.textButton} type="button" disabled={disabled} onClick={removeImage}>
                Удалить
              </button>
            )}
          </div>
          <p className={styles.srOnly} id="profile-avatar-help">Поддерживаются JPEG, PNG и WebP размером до 5 МБ.</p>
          {fileError && <p className={styles.error} id="profile-avatar-error" role="alert">{fileError}</p>}
        </div>

        <div className={styles.descriptionColumn}>
          <label className={styles.label} htmlFor="profile-description">Коротко о себе</label>
          <textarea
            id="profile-description"
            className={styles.description}
            value={description}
            rows={5}
            aria-describedby={descriptionHelp}
            disabled={disabled}
            placeholder="Чем увлекаетесь и на какие встречи хотите ходить?"
            onChange={(event) => onDescriptionChange(Array.from(event.currentTarget.value).slice(0, MAX_PROFILE_DESCRIPTION_LENGTH).join(""))}
          />
          <div className={styles.descriptionFooter}>
            <p className={styles.hint} id="profile-description-help">До {MAX_PROFILE_DESCRIPTION_LENGTH} символов</p>
            <span className={styles.counter} aria-live="polite">{Array.from(description).length}/{MAX_PROFILE_DESCRIPTION_LENGTH}</span>
          </div>
        </div>
      </div>

      {isSaving && <p className={styles.status} role="status">Сохраняем изменения…</p>}
      {errorMessage && <p className={styles.error} id="profile-basics-error" role="alert">{errorMessage}</p>}
    </section>
  );
}
