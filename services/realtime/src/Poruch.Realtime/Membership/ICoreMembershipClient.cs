namespace Poruch.Realtime.Membership;

public interface ICoreMembershipClient
{
    Task<bool> IsMemberAsync(
        Guid eventId,
        string userId,
        string? bearerToken,
        CancellationToken cancellationToken);
}
