using System.Collections.Concurrent;
using System.Security.Claims;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Poruch.Realtime.Security;

namespace Poruch.Realtime.Tests;

public sealed class ConnectionSlotServiceTests
{
    [Fact]
    public async Task AllowsFiveConnectionsAndRejectsTheSixth()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var store = new InMemoryConnectionSlotStore(time);
        var service = CreateService(store, time);
        var principal = CreatePrincipal("user-123", time.GetUtcNow().AddMinutes(10));

        var results = await Task.WhenAll(Enumerable.Range(0, 6)
            .Select(index => service.TryAcquireAsync(principal, $"connection-{index}")));

        Assert.Equal(5, results.Count(result => result));
        Assert.Equal(5, store.CountFor(service.GetAccountKey("user-123")));
    }

    [Fact]
    public async Task ConcurrentConnectionsCannotExceedFiveSlots()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var store = new InMemoryConnectionSlotStore(time);
        var service = CreateService(store, time);
        var principal = CreatePrincipal("user-123", time.GetUtcNow().AddMinutes(10));

        var results = await Task.WhenAll(Enumerable.Range(0, 40)
            .Select(index => Task.Run(() => service.TryAcquireAsync(principal, $"connection-{index}"))));

        Assert.Equal(5, results.Count(result => result));
        Assert.Equal(5, store.CountFor(service.GetAccountKey("user-123")));
    }

    [Fact]
    public async Task DisconnectReleasesSlotImmediately()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var store = new InMemoryConnectionSlotStore(time);
        var service = CreateService(store, time);
        var principal = CreatePrincipal("user-123", time.GetUtcNow().AddMinutes(10));

        for (var index = 0; index < 5; index++)
        {
            Assert.True(await service.TryAcquireAsync(principal, $"connection-{index}"));
        }

        await service.ReleaseAsync(principal, "connection-0");

        Assert.True(await service.TryAcquireAsync(principal, "replacement"));
        Assert.Equal(5, store.CountFor(service.GetAccountKey("user-123")));
    }

    [Fact]
    public async Task ExpiredSlotsAreRemovedBeforeReservingANewConnection()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var store = new InMemoryConnectionSlotStore(time);
        var service = CreateService(store, time);
        var originalPrincipal = CreatePrincipal("user-123", time.GetUtcNow().AddMinutes(1));

        for (var index = 0; index < 5; index++)
        {
            Assert.True(await service.TryAcquireAsync(originalPrincipal, $"connection-{index}"));
        }

        time.Advance(TimeSpan.FromMinutes(1) + TimeSpan.FromSeconds(16));

        var renewedPrincipal = CreatePrincipal("user-123", time.GetUtcNow().AddMinutes(10));
        Assert.True(await service.TryAcquireAsync(renewedPrincipal, "replacement"));
        Assert.Equal(1, store.CountFor(service.GetAccountKey("user-123")));
    }

    [Fact]
    public async Task RedisFailureRejectsNewConnections()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var store = new InMemoryConnectionSlotStore(time) { Failure = new IOException("Redis unavailable") };
        var service = CreateService(store, time);
        var principal = CreatePrincipal("user-123", time.GetUtcNow().AddMinutes(10));

        Assert.False(await service.TryAcquireAsync(principal, "connection-1"));
    }

    [Fact]
    public async Task MissingOrExpiredTokenExpiryRejectsConnection()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var store = new InMemoryConnectionSlotStore(time);
        var service = CreateService(store, time);

        Assert.False(await service.TryAcquireAsync(new ClaimsPrincipal(new ClaimsIdentity([
            new Claim("sub", "user-123")
        ], "Bearer")), "missing-exp"));
        Assert.False(await service.TryAcquireAsync(
            CreatePrincipal("user-123", time.GetUtcNow().AddSeconds(-1)),
            "expired"));
        Assert.Empty(store.AccountKeys);
    }

    [Fact]
    public async Task ReadsExpirationClaimMappedByJwtBearer()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var service = CreateService(new InMemoryConnectionSlotStore(time), time);
        var principal = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim("sub", "user-123"),
            new Claim(ClaimTypes.Expiration, time.GetUtcNow().AddMinutes(10).ToUnixTimeSeconds().ToString(
                System.Globalization.CultureInfo.InvariantCulture))
        ], "Bearer"));

        Assert.True(await service.TryAcquireAsync(principal, "mapped-exp"));
    }

    [Fact]
    public void RedisAccountKeyDoesNotContainTheUserId()
    {
        var time = new MutableTimeProvider(DateTimeOffset.UtcNow);
        var service = CreateService(new InMemoryConnectionSlotStore(time), time);

        var key = service.GetAccountKey("user-private-id");

        Assert.DoesNotContain("user-private-id", key, StringComparison.Ordinal);
        Assert.StartsWith("poruch:realtime:connection-slots:", key, StringComparison.Ordinal);
    }

    private static ConnectionSlotService CreateService(IConnectionSlotStore store, TimeProvider time)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Realtime:ConnectionLimitKey"] = "test-connection-limit-secret-32-chars"
            })
            .Build();

        return new ConnectionSlotService(store, configuration, time, NullLogger<ConnectionSlotService>.Instance);
    }

    private static ClaimsPrincipal CreatePrincipal(string userId, DateTimeOffset expiresAt)
    {
        return new ClaimsPrincipal(new ClaimsIdentity([
            new Claim("sub", userId),
            new Claim("exp", expiresAt.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture))
        ], "Bearer"));
    }

    private sealed class InMemoryConnectionSlotStore(TimeProvider time) : IConnectionSlotStore
    {
        private readonly object sync = new();
        private readonly Dictionary<string, Dictionary<string, DateTimeOffset>> accounts = new(StringComparer.Ordinal);

        public Exception? Failure { get; init; }

        public IReadOnlyCollection<string> AccountKeys
        {
            get
            {
                lock (sync)
                {
                    return accounts.Keys.ToArray();
                }
            }
        }

        public Task<bool> TryAcquireAsync(string accountKey, string connectionId, DateTimeOffset expiresAt)
        {
            if (Failure is { } failure)
            {
                throw failure;
            }

            lock (sync)
            {
                RemoveExpired(accountKey);
                if (!accounts.TryGetValue(accountKey, out var slots))
                {
                    slots = new Dictionary<string, DateTimeOffset>(StringComparer.Ordinal);
                    accounts.Add(accountKey, slots);
                }

                if (slots.Count >= 5)
                {
                    return Task.FromResult(false);
                }

                slots[connectionId] = expiresAt;
                return Task.FromResult(true);
            }
        }

        public Task ReleaseAsync(string accountKey, string connectionId)
        {
            if (Failure is { } failure)
            {
                throw failure;
            }

            lock (sync)
            {
                if (accounts.TryGetValue(accountKey, out var slots))
                {
                    slots.Remove(connectionId);
                    if (slots.Count == 0)
                    {
                        accounts.Remove(accountKey);
                    }
                }
            }

            return Task.CompletedTask;
        }

        public int CountFor(string accountKey)
        {
            lock (sync)
            {
                RemoveExpired(accountKey);
                return accounts.TryGetValue(accountKey, out var slots) ? slots.Count : 0;
            }
        }

        private void RemoveExpired(string accountKey)
        {
            if (!accounts.TryGetValue(accountKey, out var slots))
            {
                return;
            }

            foreach (var connectionId in slots
                         .Where(slot => slot.Value <= time.GetUtcNow())
                         .Select(slot => slot.Key)
                         .ToArray())
            {
                slots.Remove(connectionId);
            }

            if (slots.Count == 0)
            {
                accounts.Remove(accountKey);
            }
        }
    }

    private sealed class MutableTimeProvider(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset now = now;

        public override DateTimeOffset GetUtcNow() => now;

        public void Advance(TimeSpan amount) => now += amount;
    }
}
