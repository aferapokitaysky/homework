namespace Poruch.Realtime.RateLimiting;

public interface IMessageRateLimiter
{
    Task<bool> TryAcquireAsync(string userId, CancellationToken cancellationToken);
}
