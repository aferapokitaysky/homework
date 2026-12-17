export function DiscoveryLoading({ recommending = false }: { recommending?: boolean }) {
  return (
    <div className="state-card" role="status" aria-live="polite">
      <span className="loader" aria-hidden="true" />
      <p>{recommending ? "Ищем подходящие события…" : "Загружаем события…"}</p>
    </div>
  );
}
