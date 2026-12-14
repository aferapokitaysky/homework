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
            Assert.True(registry.TryTrack(eventId, connectionId));
        }

        await registry.RevokeEventAsync(eventId, groups, CancellationToken.None);
        await registry.RevokeEventAsync(eventId, groups, CancellationToken.None);

        Assert.True(registry.IsEventCancelled(eventId));
        Assert.False(registry.TryTrack(eventId, "connection-c"));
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

        Assert.True(registry.TryTrack(firstEventId, connectionId));
        Assert.True(registry.TryTrack(secondEventId, connectionId));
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
            Assert.True(registry.TryTrack(eventId, connectionId));
        }

        var failure = await Assert.ThrowsAsync<AggregateException>(() =>
            registry.RevokeEventAsync(eventId, groups, CancellationToken.None));

        Assert.Single(failure.InnerExceptions);
        Assert.True(registry.IsEventCancelled(eventId));
        Assert.False(registry.TryTrack(eventId, "connection-d"));
        Assert.Equal(new[] { "connection-a", "connection-c" }, groups.RemovedConnections.Order());
        Assert.Equal([eventId], registry.GetEvents("connection-b"));
        Assert.Empty(registry.GetEvents("connection-a"));
        Assert.Empty(registry.GetEvents("connection-c"));

        groups.FailConnectionId = null;
        await registry.RevokeEventAsync(eventId, groups, CancellationToken.None);

        Assert.All(connectionIds, connectionId => Assert.Empty(registry.GetEvents(connectionId)));
        Assert.Equal(connectionIds.Order(), groups.RemovedConnections.Order());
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
