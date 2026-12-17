"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorText } from "@/lib/http";
import styles from "./ProfileContactsSection.module.css";

export type ProfileContactsValue = {
  contactEmail: string;
  contactPhone: string;
  contactTelegram: string;
  showContactsToFriendsAndParticipants: boolean;
};

type Props = {
  value: ProfileContactsValue;
  onSave: (value: ProfileContactsValue) => void | Promise<void>;
  isSaving: boolean;
};

export function normalizeProfileContacts(value: ProfileContactsValue): ProfileContactsValue {
  return {
    ...value,
    contactEmail: value.contactEmail.trim(),
    contactPhone: value.contactPhone.trim(),
    contactTelegram: value.contactTelegram.trim().replace(/^@/, ""),
  };
}

export function ProfileContactsSection({ value, onSave, isSaving }: Props) {
  const [draft, setDraft] = useState(value);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  useEffect(() => {
    setDraft(value);
  }, [
    value.contactEmail,
    value.contactPhone,
    value.contactTelegram,
    value.showContactsToFriendsAndParticipants,
  ]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || submitting.current) return;
    submitting.current = true;
    setSaved(false);
    setError("");
    try {
      await onSave(normalizeProfileContacts(draft));
      setSaved(true);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      submitting.current = false;
    }
  }

  function updateDraft(next: ProfileContactsValue) {
    setDraft(next);
    setSaved(false);
    setError("");
  }

  return (
    <section className={styles.section} aria-labelledby="profile-contacts-title">
      <div className={styles.heading}>
        <h2 id="profile-contacts-title">Контакты</h2>
        <p>Добавьте способы связи. Email для входа в аккаунт здесь не меняется.</p>
      </div>

      <form className={styles.form} onSubmit={(event) => void submit(event)} aria-busy={isSaving}>
        <label className={styles.field} htmlFor="profile-contact-email">
          Контактный email
          <input
            id="profile-contact-email"
            name="contactEmail"
            type="email"
            disabled={isSaving}
            autoComplete="email"
            maxLength={254}
            value={draft.contactEmail}
            onChange={(event) => updateDraft({ ...draft, contactEmail: event.target.value })}
          />
        </label>

        <label className={styles.field} htmlFor="profile-contact-phone">
          Телефон
          <input
            id="profile-contact-phone"
            name="contactPhone"
            type="tel"
            disabled={isSaving}
            autoComplete="tel"
            inputMode="tel"
            maxLength={16}
            pattern="\+[1-9][0-9]{7,14}"
            placeholder="+380501234567"
            title="Введите номер в международном формате, например +380501234567"
            value={draft.contactPhone}
            onChange={(event) => updateDraft({ ...draft, contactPhone: event.target.value })}
          />
          <small>Международный формат, например +380501234567.</small>
        </label>

        <label className={styles.field} htmlFor="profile-contact-telegram">
          Telegram
          <span className={styles.telegramInput}>
            <span aria-hidden="true">@</span>
            <input
              id="profile-contact-telegram"
              name="contactTelegram"
              type="text"
              disabled={isSaving}
              autoComplete="off"
              maxLength={33}
              pattern="@?[A-Za-z][A-Za-z0-9_]{4,31}"
              placeholder="username"
              title="Имя пользователя Telegram: от 5 до 32 символов, начиная с буквы"
              value={draft.contactTelegram}
              onChange={(event) => updateDraft({ ...draft, contactTelegram: event.target.value })}
            />
          </span>
          <small>Укажите имя пользователя, например username.</small>
        </label>

        <label className={styles.privacyChoice} htmlFor="profile-show-contacts">
          <input
            id="profile-show-contacts"
            name="showContactsToFriendsAndParticipants"
            type="checkbox"
            disabled={isSaving}
            checked={draft.showContactsToFriendsAndParticipants}
            onChange={(event) => updateDraft({ ...draft, showContactsToFriendsAndParticipants: event.target.checked })}
          />
          <span className={styles.checkboxMark} aria-hidden="true" />
          <span className={styles.privacyText}>
            <strong>Показывать мои контакты</strong>
            <span>Только принятым друзьям и подтверждённым участникам моих опубликованных публичных событий.</span>
          </span>
        </label>

        <p className={styles.privacyNote}>
          Контакты скрыты по умолчанию. Подписка, заявка на участие и участие в приватном или отменённом событии доступа не дают.
        </p>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {saved && <p className={styles.success} role="status">Контакты сохранены.</p>}

        <div className={styles.actions}>
          <button className={styles.saveButton} type="submit" disabled={isSaving}>
            {isSaving ? "Сохраняем…" : "Сохранить контакты"}
          </button>
        </div>
      </form>
    </section>
  );
}
