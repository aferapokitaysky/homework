using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Caching.Memory;
using Poruch.Realtime.Hubs;

namespace Poruch.Realtime.Messaging;

public sealed class RoomConnectionRegistry(IMemoryCache cache)
{
    private static readonly TimeSpan CancelledEventLifetime = TimeSpan.FromHours(1);
    private readonly object sync = new();
    private readonly ConcurrentDictionary<Guid, HashSet<string>> connectionsByEvent = new();
    private readonly Dictionary<string, HashSet<Guid>> eventsByConnection = [];

    public bool IsEventCancelled(Guid eventId) => cache.TryGetValue(CancelledKey(eventId), out _);

    public bool TryTrack(Guid eventId, string connectionId)
    {
        lock (sync)
        {
            if (IsEventCancelled(eventId))
            {
                return false;
            }

            connectionsByEvent.GetOrAdd(eventId, _ => []).Add(connectionId);
            if (!eventsByConnection.TryGetValue(connectionId, out var eventIds))
            {
                eventIds = [];
                eventsByConnection.Add(connectionId, eventIds);
            }

            eventIds.Add(eventId);
            return true;
        }
    }

    public void Untrack(Guid eventId, string connectionId)
    {
        lock (sync)
        {
            if (connectionsByEvent.TryGetValue(eventId, out var connections))
            {
                connections.Remove(connectionId);
                if (connections.Count == 0)
                {
                    connectionsByEvent.TryRemove(eventId, out _);
                }
            }

            if (eventsByConnection.TryGetValue(connectionId, out var eventIds))
            {
                eventIds.Remove(eventId);
                if (eventIds.Count == 0)
                {
                    eventsByConnection.Remove(connectionId);
                }
            }
        }
    }

    public Guid[] GetEvents(string connectionId)
    {
        lock (sync)
        {
            return eventsByConnection.TryGetValue(connectionId, out var eventIds)
                ? eventIds.ToArray()
                : [];
        }
    }

    public async Task RevokeEventAsync(Guid eventId, IGroupManager groups, CancellationToken cancellationToken)
    {
        string[] connectionIds;
        lock (sync)
        {
            cache.Set(CancelledKey(eventId), true, CancelledEventLifetime);
            connectionIds = connectionsByEvent.TryGetValue(eventId, out var connections)
                ? connections.ToArray()
                : [];
        }

        List<Exception>? failures = null;
        foreach (var connectionId in connectionIds)
        {
            try
            {
                await groups.RemoveFromGroupAsync(connectionId, EventsHub.RoomName(eventId), cancellationToken);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception exception)
            {
                (failures ??= []).Add(exception);
                continue;
            }

            Untrack(eventId, connectionId);
        }

        if (failures is not null)
        {
            throw new AggregateException("One or more event room connections could not be revoked.", failures);
        }
    }

    private static string CancelledKey(Guid eventId) => $"cancelled-event:{eventId:N}";
}
