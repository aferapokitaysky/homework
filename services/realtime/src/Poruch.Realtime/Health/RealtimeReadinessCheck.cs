using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Npgsql;
using Poruch.Realtime.Authentication;
using Poruch.Realtime.Data;
using StackExchange.Redis;

namespace Poruch.Realtime.Health;

public sealed class RealtimeReadinessCheck(
    RealtimeDbContext database,
    IConnectionMultiplexer redis,
    JwksKeyStore jwks) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        try
        {
            if (!jwks.HasSigningKeys)
            {
                return HealthCheckResult.Unhealthy("Core signing keys are unavailable.");
            }

            if (!await database.Database.CanConnectAsync(cancellationToken))
            {
                return HealthCheckResult.Unhealthy("Realtime PostgreSQL is unavailable.");
            }

            await redis.GetDatabase().PingAsync();
            return HealthCheckResult.Healthy();
        }
        catch (Exception exception) when (exception is NpgsqlException or RedisException or TimeoutException)
        {
            return HealthCheckResult.Unhealthy("Realtime dependencies are unavailable.", exception);
        }
    }
}
