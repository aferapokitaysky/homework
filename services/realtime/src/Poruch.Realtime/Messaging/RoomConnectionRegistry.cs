using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Caching.Memory;
using Poruch.Realtime.Hubs;

namespace Poruch.Realtime.Messaging;

public sealed class RoomConnectionRegistry(IMemoryCache cache)
{
    private static readonly TimeSpan CancelledEventLifetime = TimeSpan.FromHours(1);
    private static readonly TimeSpan RevokedMembershipLifetime = TimeSpan.FromMinutes(15);
    private readonly SemaphoreSlim[] membershipLocks = Enumerable.Range(0, 256)
        .Select(_ => new SemaphoreSlim(1, 1))
        .ToArray();
    private readonly object sync = new();
    private readonly Dictionary<Guid, Dictionary<string, HashSet<string>>> connectionsByEvent = [];
    private readonly Dictionary<string, HashSet<Guid>> eventsByConnection = [];

    public bool IsEventCancelled(Guid eventId) => cache.TryGetValue(CancelledKey(eventId), out _);

    public async ValueTask<IAsyncDisposable> LockMembershipAsync(
        Guid eventId,
        string userId,
        CancellationToken cancellationToken)
    {
        var lockIndex = (int)(HashCode.Combine(eventId, userId) & (membershipLocks.Length - 1));
        var membershipLock = membershipLocks[lockIndex];
        await membershipLock.WaitAsync(cancellationToken);
        return new MembershipLock(membershipLock);
    }

    public bool IsMembershipRevoked(Guid eventId, string userId) =>
        cache.TryGetValue(RevokedMembershipKey(eventId, userId), out _);

    public void AllowMembership(Guid eventId, string userId) =>
        cache.Remove(RevokedMembershipKey(eventId, userId));

    public bool TryTrack(Guid eventId, string userId, string connectionId)
    {
        lock (sync)
        {
            if (IsEventCancelled(eventId))
            {
                return false;
            }

            if (!connectionsByEvent.TryGetValue(eventId, out var users))
            {
                users = [];
                connectionsByEvent.Add(eventId, users);
            }

            if (!users.TryGetValue(userId, out var connections))
            {
                connections = [];
                users.Add(userId, connections);
            }

            connections.Add(connectionId);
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
                var emptyUsers = connections
                    .Where(pair => pair.Value.Remove(connectionId) && pair.Value.Count == 0)
                    .Select(pair => pair.Key)
                    .ToArray();
                foreach (var userId in emptyUsers)
                {
                    connections.Remove(userId);
                }

                if (connections.Count == 0)
                {
                    connectionsByEvent.Remove(eventId);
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

    public async Task RevokeMembershipAsync(
        Guid eventId,
        string userId,
        IGroupManager groups,
        CancellationToken cancellationToken)
    {
        await using var membershipLock = await LockMembershipAsync(eventId, userId, cancellationToken);
        cache.Set(RevokedMembershipKey(eventId, userId), true, RevokedMembershipLifetime);

        string[] connectionIds;
        lock (sync)
        {
            connectionIds = connectionsByEvent.TryGetValue(eventId, out var users) &&
                users.TryGetValue(userId, out var connections)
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
            throw new AggregateException("One or more member connections could not be revoked.", failures);
        }
    }

    public async Task RevokeEventAsync(Guid eventId, IGroupManager groups, CancellationToken cancellationToken)
    {
        string[] connectionIds;
        lock (sync)
        {
            cache.Set(CancelledKey(eventId), true, CancelledEventLifetime);
            connectionIds = connectionsByEvent.TryGetValue(eventId, out var users)
                ? users.Values.SelectMany(connections => connections).ToArray()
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

    private static string RevokedMembershipKey(Guid eventId, string userId)
    {
        var userHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(userId)));
        return $"revoked-membership:{eventId:N}:{userHash}";
    }

    private sealed class MembershipLock(SemaphoreSlim semaphore) : IAsyncDisposable
    {
        public ValueTask DisposeAsync()
        {
            semaphore.Release();
            return ValueTask.CompletedTask;
        }
    }
}
