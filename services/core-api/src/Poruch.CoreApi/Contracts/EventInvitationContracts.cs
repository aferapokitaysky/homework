using System.ComponentModel.DataAnnotations;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Contracts;

public sealed record InviteFriendRequest([param: Required] Guid UserId);

public sealed record DecideEventInvitationRequest([param: Required] EventInvitationDecision Decision);

public enum EventInvitationDecision
{
    Accept,
    Decline
}

public sealed record EventInvitationResponse(
    Guid Id,
    Guid EventId,
    Guid InviterId,
    Guid InviteeId,
    EventInvitationStatus Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record EventInvitationInboxItem(
    Guid Id,
    Guid EventId,
    string EventTitle,
    DateTimeOffset StartsAt,
    EventVisibility Visibility,
    Guid InviterId,
    string InviterDisplayName,
    EventInvitationStatus Status,
    DateTimeOffset CreatedAt);

public sealed record EventInvitationInboxResponse(IReadOnlyList<EventInvitationInboxItem> Items, int Total);

public sealed record InvitableFriend(Guid Id, string DisplayName);

public sealed record InvitableFriendResponse(IReadOnlyList<InvitableFriend> Items, int Total);
