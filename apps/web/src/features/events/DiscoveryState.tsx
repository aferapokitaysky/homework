type DiscoveryStateProps = {
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
  role?: "alert" | "status";
};

export function DiscoveryState({ title, message, actionLabel, onAction, role = "status" }: DiscoveryStateProps) {
  return (
    <div className="discovery-state" role={role}>
      <div className="discovery-state-copy">
        <strong>{title}</strong>
        <span>{message}</span>
      </div>
      <button type="button" onClick={onAction}>{actionLabel}</button>
    </div>
  );
}
