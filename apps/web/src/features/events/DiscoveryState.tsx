import { X } from "lucide-react";
import { AnimatedIllustration } from "../AnimatedIllustration";

type DiscoveryStateProps = {
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
  onDismiss?: () => void;
  role?: "alert" | "status";
  illustration?: { src: string; width: number; height: number; motionKey?: string };
};

export function DiscoveryState({ title, message, actionLabel, onAction, onDismiss, role = "status", illustration }: DiscoveryStateProps) {
  return (
    <div className={`discovery-state${illustration ? " discovery-state--illustrated" : ""}`} role={role}>
      {onDismiss && <button className="discovery-state-close" type="button" onClick={onDismiss} aria-label="Закрыть сообщение"><X size={17} aria-hidden="true" /></button>}
      {illustration && <span className="discovery-state-art" aria-hidden="true"><AnimatedIllustration key={illustration.motionKey ?? illustration.src} gesture={Boolean(illustration.motionKey)} src={illustration.src} alt="" width={illustration.width} height={illustration.height} /></span>}
      <div className="discovery-state-copy">
        <strong>{title}</strong>
        <span>{message}</span>
      </div>
      <button type="button" onClick={onAction}>{actionLabel}</button>
    </div>
  );
}
