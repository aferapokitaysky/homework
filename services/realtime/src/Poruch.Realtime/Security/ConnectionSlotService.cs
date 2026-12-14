using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.IdentityModel.JsonWebTokens;

namespace Poruch.Realtime.Security;

public interface IConnectionSlotService
{
    Task<bool> TryAcquireAsync(ClaimsPrincipal principal, string connectionId);

    Task ReleaseAsync(ClaimsPrincipal principal, string connectionId);
}

public sealed class ConnectionSlotService(
    IConnectionSlotStore store,
    IConfiguration configuration,
    TimeProvider timeProvider,
    ILogger<ConnectionSlotService> logger) : IConnectionSlotService
{
    private static readonly TimeSpan ExpirationGrace = TimeSpan.FromSeconds(15);
    private readonly byte[] key = Encoding.UTF8.GetBytes(
        configuration["Realtime:ConnectionLimitKey"]
        ?? configuration["Core:ServiceToken"]
        ?? throw new InvalidOperationException("Realtime:ConnectionLimitKey is required."));

    public async Task<bool> TryAcquireAsync(ClaimsPrincipal principal, string connectionId)
    {
        if (!TryGetIdentity(principal, out var userId) || !TryGetExpiration(principal, out var expiresAt))
        {
            logger.LogWarning("Realtime connection rejected because its authenticated identity or expiry is missing.");
            return false;
        }

        if (expiresAt <= timeProvider.GetUtcNow())
        {
            return false;
        }

        expiresAt += ExpirationGrace;
        try
        {
            return await store.TryAcquireAsync(GetAccountKey(userId), connectionId, expiresAt);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError(exception, "Realtime connection slot could not be reserved; rejecting the connection.");
            return false;
        }
    }

    public async Task ReleaseAsync(ClaimsPrincipal principal, string connectionId)
    {
        if (!TryGetIdentity(principal, out var userId))
        {
            return;
        }

        try
        {
            await store.ReleaseAsync(GetAccountKey(userId), connectionId);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogWarning(exception, "Realtime connection slot release failed; Redis expiry will remove it.");
        }
    }

    internal string GetAccountKey(string userId)
    {
        var digest = HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(userId));
        return $"poruch:realtime:connection-slots:{Convert.ToHexString(digest).ToLowerInvariant()}";
    }

    internal static bool TryGetExpiration(ClaimsPrincipal principal, out DateTimeOffset expiresAt)
    {
        var expiration = principal.FindFirst(JwtRegisteredClaimNames.Exp)?.Value
            ?? principal.FindFirst("exp")?.Value
            ?? principal.FindFirst(ClaimTypes.Expiration)?.Value;

        if (long.TryParse(expiration, out var unixSeconds))
        {
            try
            {
                expiresAt = DateTimeOffset.FromUnixTimeSeconds(unixSeconds);
                return true;
            }
            catch (ArgumentOutOfRangeException)
            {
                expiresAt = default;
                return false;
            }
        }

        expiresAt = default;
        return false;
    }

    private static bool TryGetIdentity(ClaimsPrincipal principal, out string userId)
    {
        userId = principal.FindFirstValue("sub")
            ?? principal.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? string.Empty;
        return !string.IsNullOrWhiteSpace(userId);
    }
}
