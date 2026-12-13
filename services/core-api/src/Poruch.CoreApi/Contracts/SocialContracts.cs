using System.ComponentModel.DataAnnotations;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Contracts;

public sealed record SocialUserResponse(Guid Id, string DisplayName, DateTimeOffset ConnectedAt);

public sealed record SocialConnectionPageResponse(IReadOnlyList<SocialUserResponse> Items, int Page, int PageSize, int Total);

public sealed record FriendshipResponse(
    Guid UserIdA,
    Guid UserIdB,
    Guid RequestedByUserId,
    FriendshipStatus Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record ModerateFriendRequest([param: Required] FriendshipDecision Decision);

public enum FriendshipDecision
{
    Accept,
    Reject
}
