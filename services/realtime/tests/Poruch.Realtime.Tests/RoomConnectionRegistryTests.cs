using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Caching.Memory;
using Poruch.Realtime.Hubs;
using Poruch.Realtime.Messaging;

namespace Poruch.Realtime.Tests;

public sealed class RoomConnectionRegistryTests
{
    [Fact]
    public async Task RevokingEventRemovesAllConnectionsAndRejectsLaterJoins()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var registry = new RoomConnectionRegistry(cache);
        var groups = new RecordingGroupManager();
        var eventId = Guid.NewGuid();
        var connectionIds = new[] { "connection-a", "connection-b" };

        foreach (var connectionId in connectionIds)
        {
            Assert.True(registry.TryTrack(eventId, $"user-{connectionId}", connectionId));
        }

        await registry.RevokeEventAsync(eventId, groups, CancellationToken.None);
        await registry.RevokeEventAsync(eventId, groups, CancellationToken.None);

        Assert.True(registry.IsEventCancelled(eventId));
        Assert.False(registry.TryTrack(eventId, "user-c", "connection-c"));
        Assert.Equal(connectionIds.Order(), groups.RemovedConnections.Order());
        Assert.All(connectionIds, connectionId => Assert.Empty(registry.GetEvents(connectionId)));
    }

    [Fact]
    public async Task RevokingOneEventKeepsConnectionTrackedInOtherRooms()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var registry = new RoomConnectionRegistry(cache);
        var groups = new RecordingGroupManager();
        var firstEventId = Guid.NewGuid();
        var secondEventId = Guid.NewGuid();
        const string connectionId = "connection-a";

        Assert.True(registry.TryTrack(firstEventId, "user-a", connectionId));
        Assert.True(registry.TryTrack(secondEventId, "user-a", connectionId));
        await registry.RevokeEventAsync(firstEventId, groups, CancellationToken.None);

        Assert.Equal([secondEventId], registry.GetEvents(connectionId));
        Assert.Equal([EventsHub.RoomName(firstEventId)], groups.RemovedRooms);
    }

    [Fact]
    public async Task RevocationContinuesAfterOneConnectionRemovalFailsAndCanBeRetried()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var registry = new RoomConnectionRegistry(cache);
        var groups = new RecordingGroupManager { FailConnectionId = "connection-b" };
        var eventId = Guid.NewGuid();
        var connectionIds = new[] { "connection-a", "connection-b", "connection-c" };

        foreach (var connectionId in connectionIds)
        {
            Assert.True(registry.TryTrack(eventId, $"user-{connectionId}", connectionId));
        }

        var failure = await Assert.ThrowsAsync<AggregateException>(() =>
            registry.RevokeEventAsync(eventId, groups, CancellationToken.None));

        Assert.Single(failure.InnerExceptions);
        Assert.True(registry.IsEventCancelled(eventId));
        Assert.False(registry.TryTrack(eventId, "user-d", "connection-d"));
        Assert.Equal(new[] { "connection-a", "connection-c" }, groups.RemovedConnections.Order());
        Assert.Equal([eventId], registry.GetEvents("connection-b"));
        Assert.Empty(registry.GetEvents("connection-a"));
        Assert.Empty(registry.GetEvents("connection-c"));

        groups.FailConnectionId = null;
        await registry.RevokeEventAsync(eventId, groups, CancellationToken.None);

        Assert.All(connectionIds, connectionId => Assert.Empty(registry.GetEvents(connectionId)));
        Assert.Equal(connectionIds.Order(), groups.RemovedConnections.Order());
    }

    [Fact]
    public async Task RevokingMembershipRemovesOnlyThatUsersConnections()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var registry = new RoomConnectionRegistry(cache);
        var groups = new RecordingGroupManager();
        var eventId = Guid.NewGuid();
        const string revokedUserId = "user-revoked";
        const string otherUserId = "user-stays";
        Assert.True(registry.TryTrack(eventId, revokedUserId, "connection-a"));
        Assert.True(registry.TryTrack(eventId, revokedUserId, "connection-b"));
        Assert.True(registry.TryTrack(eventId, otherUserId, "connection-c"));

        await registry.RevokeMembershipAsync(eventId, revokedUserId, groups, CancellationToken.None);

        Assert.True(registry.IsMembershipRevoked(eventId, revokedUserId));
        Assert.False(registry.IsMembershipRevoked(eventId, otherUserId));
        Assert.Equal(new[] { "connection-a", "connection-b" }, groups.RemovedConnections.Order());
        Assert.Equal([eventId], registry.GetEvents("connection-c"));
        Assert.Empty(registry.GetEvents("connection-a"));
    }

    [Fact]
    public async Task RevocationWaitsForInFlightSendAndRejectsTheNextOne()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var registry = new RoomConnectionRegistry(cache);
        var groups = new RecordingGroupManager();
        var eventId = Guid.NewGuid();
        const string userId = "user-racing";
        var activeSend = await registry.LockMembershipAsync(eventId, userId, CancellationToken.None);

        var revoke = registry.RevokeMembershipAsync(eventId, userId, groups, CancellationToken.None);
        Assert.False(revoke.IsCompleted);
        await activeSend.DisposeAsync();
        await revoke;

        await using var nextSend = await registry.LockMembershipAsync(eventId, userId, CancellationToken.None);
        Assert.True(registry.IsMembershipRevoked(eventId, userId));
    }

    [Fact]
    public async Task FailedConnectionRemovalKeepsRevocationAndCanBeRetried()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var registry = new RoomConnectionRegistry(cache);
        var groups = new RecordingGroupManager { FailConnectionId = "connection-a" };
        var eventId = Guid.NewGuid();
        const string userId = "user-revoked";
        Assert.True(registry.TryTrack(eventId, userId, "connection-a"));

        await Assert.ThrowsAsync<AggregateException>(() =>
            registry.RevokeMembershipAsync(eventId, userId, groups, CancellationToken.None));

        Assert.True(registry.IsMembershipRevoked(eventId, userId));
        Assert.Equal([eventId], registry.GetEvents("connection-a"));
        groups.FailConnectionId = null;
        await registry.RevokeMembershipAsync(eventId, userId, groups, CancellationToken.None);

        Assert.Empty(registry.GetEvents("connection-a"));
        Assert.Single(groups.RemovedConnections);
    }

    private sealed class RecordingGroupManager : IGroupManager
    {
        private readonly ConcurrentQueue<(string ConnectionId, string GroupName)> removed = new();

        public string? FailConnectionId { get; set; }
        public string[] RemovedConnections => removed.Select(item => item.ConnectionId).ToArray();
        public string[] RemovedRooms => removed.Select(item => item.GroupName).ToArray();

        public Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default)
        {
            if (connectionId == FailConnectionId)
            {
                throw new InvalidOperationException("Group removal failed.");
            }

            removed.Enqueue((connectionId, groupName));
            return Task.CompletedTask;
        }
    }
}
