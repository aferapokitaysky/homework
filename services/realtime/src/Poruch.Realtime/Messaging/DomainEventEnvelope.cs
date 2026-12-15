using System.Text.Json;

namespace Poruch.Realtime.Messaging;

public sealed record DomainEventEnvelope(
    Guid EventId,
    string EventType,
    int SchemaVersion,
    DateTimeOffset OccurredAt,
    Guid AggregateId,
    Guid? RecipientUserId,
    JsonElement? Payload = null);

internal static class DomainEventTypes
{
    public const string EventCancelled = "event.cancelled";
    public const string MembershipApproved = "membership.approved";
    public const string MembershipRejected = "membership.rejected";
    public const string MembershipRevoked = "membership.revoked";
    public const string ReviewRequested = "review.requested";

    public static readonly string[] Supported =
    [
        EventCancelled,
        MembershipApproved,
        MembershipRejected,
        MembershipRevoked,
        ReviewRequested
    ];

    public static bool IsMembershipDecision(string eventType) =>
        eventType is MembershipApproved or MembershipRejected;

    public static bool RequiresRecipient(string eventType) =>
        IsMembershipDecision(eventType) || eventType is MembershipRevoked or ReviewRequested;
}
