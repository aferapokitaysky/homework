"use client";

import { useEffect, useState, type FormEvent } from "react";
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

  useEffect(() => {
    setDraft(value);
  }, [
    value.contactEmail,
    value.contactPhone,
    value.contactTelegram,
    value.showContactsToFriendsAndParticipants,
  ]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    void onSave(normalizeProfileContacts(draft));
  }

  return (
    <section className={styles.section} aria-labelledby="profile-contacts-title">
      <div className={styles.heading}>
        <h2 id="profile-contacts-title">Контакты</h2>
        <p>Добавьте способы связи. Email для входа в аккаунт здесь не меняется.</p>
      </div>

      <form className={styles.form} onSubmit={submit} aria-busy={isSaving}>
        <label className={styles.field} htmlFor="profile-contact-email">
          Контактный email
          <input
            id="profile-contact-email"
            name="contactEmail"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={draft.contactEmail}
            onChange={(event) => setDraft({ ...draft, contactEmail: event.target.value })}
          />
        </label>

        <label className={styles.field} htmlFor="profile-contact-phone">
          Телефон
          <input
            id="profile-contact-phone"
            name="contactPhone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            maxLength={16}
            pattern="\+[1-9][0-9]{7,14}"
            placeholder="+380501234567"
            title="Введите номер в международном формате, например +380501234567"
            value={draft.contactPhone}
            onChange={(event) => setDraft({ ...draft, contactPhone: event.target.value })}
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
              autoComplete="off"
              maxLength={33}
              pattern="@?[A-Za-z][A-Za-z0-9_]{4,31}"
              placeholder="username"
              title="Имя пользователя Telegram: от 5 до 32 символов, начиная с буквы"
              value={draft.contactTelegram}
              onChange={(event) => setDraft({ ...draft, contactTelegram: event.target.value })}
            />
          </span>
          <small>Укажите имя пользователя, например username.</small>
        </label>

        <label className={styles.privacyChoice} htmlFor="profile-show-contacts">
          <input
            id="profile-show-contacts"
            name="showContactsToFriendsAndParticipants"
            type="checkbox"
            checked={draft.showContactsToFriendsAndParticipants}
            onChange={(event) => setDraft({ ...draft, showContactsToFriendsAndParticipants: event.target.checked })}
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

        <div className={styles.actions}>
          <button className={styles.saveButton} type="submit" disabled={isSaving}>
            {isSaving ? "Сохраняем…" : "Сохранить контакты"}
          </button>
        </div>
      </form>
    </section>
  );
}
