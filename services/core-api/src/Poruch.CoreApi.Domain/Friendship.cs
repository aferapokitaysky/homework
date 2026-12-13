namespace Poruch.CoreApi.Domain;

public enum FriendshipStatus
{
    Pending,
    Accepted,
    Rejected
}

public sealed class Friendship
{
    public Guid UserIdA { get; set; }
    public Guid UserIdB { get; set; }
    public Guid RequestedByUserId { get; set; }
    public FriendshipStatus Status { get; set; } = FriendshipStatus.Pending;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
