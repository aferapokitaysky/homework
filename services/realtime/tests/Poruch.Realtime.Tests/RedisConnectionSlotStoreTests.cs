using Poruch.Realtime.Security;
using StackExchange.Redis;

namespace Poruch.Realtime.Tests;

public sealed class RedisConnectionSlotStoreTests
{
    [RedisRequiredFact]
    [Trait("Category", "RedisIntegration")]
    public async Task LuaStoreEnforcesLimitReleaseAndExpiryWhenRedisIsConfigured()
    {
        var redisConnection = Environment.GetEnvironmentVariable("PORUCH_REDIS_TEST_CONNECTION");
        using var connection = await ConnectionMultiplexer.ConnectAsync(redisConnection!);
        var database = connection.GetDatabase();
        var store = new RedisConnectionSlotStore(connection);
        var key = $"poruch:test:connection-slots:{Guid.NewGuid():N}";
        var expiry = DateTimeOffset.UtcNow.AddMinutes(5);

        try
        {
            var results = await Task.WhenAll(Enumerable.Range(0, 40)
                .Select(index => store.TryAcquireAsync(key, $"connection-{index}", expiry)));

            Assert.Equal(5, results.Count(result => result));
            Assert.False(await store.TryAcquireAsync(key, "sixth", expiry));

            var acceptedConnection = Array.FindIndex(results, result => result);
            await store.ReleaseAsync(key, $"connection-{acceptedConnection}");
            Assert.True(await store.TryAcquireAsync(key, "replacement", expiry));

            var expiringKey = $"{key}:expiry";
            Assert.True(await store.TryAcquireAsync(expiringKey, "expired-slot", DateTimeOffset.UtcNow.AddMilliseconds(500)));
            await Task.Delay(TimeSpan.FromSeconds(1));
            Assert.False(await database.KeyExistsAsync(expiringKey));
            Assert.True(await store.TryAcquireAsync(expiringKey, "after-expiry", DateTimeOffset.UtcNow.AddMinutes(5)));
        }
        finally
        {
            await database.KeyDeleteAsync(key);
            await database.KeyDeleteAsync($"{key}:expiry");
        }
    }
}

public sealed class RedisRequiredFactAttribute : FactAttribute
{
    public RedisRequiredFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("PORUCH_REDIS_TEST_CONNECTION")))
        {
            Skip = "Set PORUCH_REDIS_TEST_CONNECTION to run Redis integration checks.";
        }
    }
}
