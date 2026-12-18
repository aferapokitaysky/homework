export function DiscoveryLoading({ recommending = false, layout = "map" }: { recommending?: boolean; layout?: "map" | "list" }) {
  const message = recommending ? "Ищем подходящие события…" : "Загружаем события…";
  if (layout === "list") {
    return (
      <div className="discovery-loading-list" role="status" aria-live="polite">
        <p>{message}</p>
        <div className="discovery-loading-cards" aria-hidden="true">
          {[0, 1, 2].map(index => <div className="discovery-loading-card" key={index}>
            <span /><div><i /><i /><i /></div>
          </div>)}
        </div>
      </div>
    );
  }
  return (
    <div className="state-card" role="status" aria-live="polite">
      <span className="loader" aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
