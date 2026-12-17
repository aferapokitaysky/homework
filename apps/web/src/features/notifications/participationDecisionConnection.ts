import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import { apiBase, getHubUrl, realtimeToken } from "../../lib/chat";
import { createNotificationDeduplicator, parseParticipationDecision, type ParticipationDecision } from "./participationDecision";
import { parseReviewRequested, type ReviewRequested } from "./reviewRequested";

export function connectParticipationDecisionNotifications(
  onDecision: (decision: ParticipationDecision) => void,
  onUnavailable: () => void,
  onReviewRequested?: (notification: ReviewRequested) => void,
  onAvailable?: () => void,
) {
  const lifetime = new AbortController();
  const acceptNotification = createNotificationDeduplicator();
  const acceptReviewRequest = createNotificationDeduplicator();
  let token: Awaited<ReturnType<typeof realtimeToken>> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 1000;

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
  const connected = () => {
    if (lifetime.signal.aborted) return;
    retryDelay = 1000;
    onAvailable?.();
  };
  const retry = () => {
    if (lifetime.signal.aborted || retryTimer !== undefined) return;
    token = undefined;
    onUnavailable();
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      retryDelay = Math.min(retryDelay * 2, 30_000);
      void connection.start().then(connected, retry);
    }, retryDelay);
  };
  connection.onreconnecting(() => { token = undefined; });
  connection.onreconnected(connected);
  connection.onclose(() => {
    retry();
  });
  void connection.start().then(connected, retry);

  return {
    stop() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      clearTimeout(retryTimer);
      token = undefined;
      connection.off("ParticipationRequestDecision", receive);
      connection.off("ReviewRequested", receiveReviewRequest);
      void connection.stop();
    },
  };
}
