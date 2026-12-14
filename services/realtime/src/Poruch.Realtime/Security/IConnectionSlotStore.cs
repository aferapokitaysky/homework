namespace Poruch.Realtime.Security;

public interface IConnectionSlotStore
{
    Task<bool> TryAcquireAsync(string accountKey, string connectionId, DateTimeOffset expiresAt);

    Task ReleaseAsync(string accountKey, string connectionId);
}
