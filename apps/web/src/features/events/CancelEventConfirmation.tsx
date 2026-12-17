type Props = {
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onDismiss: () => void;
};

export function CancelEventConfirmation({ busy, error, onConfirm, onDismiss }: Props) {
  return (
    <div className="stack">
      <p>Отменить событие? Оно исчезнет из каталога.</p>
      {error && <p className="form-message" role="alert">{error}</p>}
      <button className="button button--dark detail-action" disabled={busy} onClick={onConfirm}>
        {busy ? "Отменяем…" : "Подтвердить отмену"}
      </button>
      <button className="button button--quiet detail-action" disabled={busy} onClick={onDismiss}>Оставить событие</button>
    </div>
  );
}
