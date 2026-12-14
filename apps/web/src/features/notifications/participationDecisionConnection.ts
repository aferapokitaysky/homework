import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import { apiBase, getHubUrl, realtimeToken } from "../../lib/chat";
import { createNotificationDeduplicator, parseParticipationDecision, type ParticipationDecision } from "./participationDecision";
import { parseReviewRequested, type ReviewRequested } from "./reviewRequested";

export function connectParticipationDecisionNotifications(
  onDecision: (decision: ParticipationDecision) => void,
  onUnavailable: () => void,
  onReviewRequested?: (notification: ReviewRequested) => void,
) {
  const lifetime = new AbortController();
  const acceptNotification = createNotificationDeduplicator();
  const acceptReviewRequest = createNotificationDeduplicator();
  let token: Awaited<ReturnType<typeof realtimeToken>> | undefined;

  const connection = new HubConnectionBuilder()
    .withUrl(getHubUrl(apiBase), {
      accessTokenFactory: async () => {
        lifetime.signal.throwIfAborted();
        if (!token || token.expiresAt <= Date.now()) token = await realtimeToken(lifetime.signal);
        return token.accessToken;
      },
    })
    .withAutomaticReconnect([0, 2000, 5000, 10000])
    .configureLogging(LogLevel.None)
    .build();

  const receive = (value: unknown) => {
    if (lifetime.signal.aborted) return;
    const decision = parseParticipationDecision(value);
    if (decision && acceptNotification(decision.notificationId)) onDecision(decision);
  };

  connection.on("ParticipationRequestDecision", receive);
  const receiveReviewRequest = (value: unknown) => {
    if (lifetime.signal.aborted) return;
    const notification = parseReviewRequested(value);
    if (notification && acceptReviewRequest(notification.notificationId)) onReviewRequested?.(notification);
  };
  connection.on("ReviewRequested", receiveReviewRequest);
  connection.onreconnecting(() => { token = undefined; });
  connection.onclose(() => {
    if (!lifetime.signal.aborted) onUnavailable();
  });
  void connection.start().catch(() => {
    if (!lifetime.signal.aborted) onUnavailable();
  });

  return {
    stop() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      token = undefined;
      connection.off("ParticipationRequestDecision", receive);
      connection.off("ReviewRequested", receiveReviewRequest);
      void connection.stop();
    },
  };
}
