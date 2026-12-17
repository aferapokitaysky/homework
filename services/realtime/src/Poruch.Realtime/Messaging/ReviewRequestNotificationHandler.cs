using System.Buffers.Binary;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Poruch.Realtime.Data;
using Poruch.Realtime.Hubs;

namespace Poruch.Realtime.Messaging;

public sealed record ReviewRequestNotification(
    Guid NotificationId,
    Guid EventId,
    string Title,
    DateTimeOffset EndsAt);

public interface IReviewRequestNotificationSender
{
    Task SendAsync(string userId, ReviewRequestNotification notification, CancellationToken cancellationToken);
}

public sealed class SignalRReviewRequestNotificationSender(IHubContext<EventsHub> hubContext)
    : IReviewRequestNotificationSender
{
    public Task SendAsync(
        string userId,
        ReviewRequestNotification notification,
        CancellationToken cancellationToken) =>
        hubContext.Clients.User(userId).SendAsync("ReviewRequested", notification, cancellationToken);
}

public sealed class ReviewRequestNotificationHandler(
    RealtimeDbContext database,
    IReviewRequestNotificationSender sender,
    TimeProvider timeProvider)
{
    public async Task<bool> HandleAsync(DomainEventEnvelope message, CancellationToken cancellationToken)
    {
        var notification = ParseNotification(message);
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        if (database.Database.IsNpgsql())
        {
            var idBytes = message.EventId.ToByteArray();
            var lockKey1 = BinaryPrimitives.ReadInt32LittleEndian(idBytes.AsSpan(0, sizeof(int)));
            var lockKey2 = BinaryPrimitives.ReadInt32LittleEndian(idBytes.AsSpan(sizeof(int), sizeof(int)));
            await database.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT pg_advisory_xact_lock({lockKey1}, {lockKey2})",
                cancellationToken);
        }

        if (await database.ProcessedDomainEvents.AnyAsync(item => item.Id == message.EventId, cancellationToken))
        {
            await transaction.CommitAsync(cancellationToken);
            return false;
        }

        await sender.SendAsync(message.RecipientUserId!.Value.ToString(), notification, cancellationToken);
        database.Notifications.Add(new UserNotification
        {
            Id = message.EventId,
            UserId = message.RecipientUserId!.Value,
            Kind = "review",
            TargetId = notification.EventId,
            Title = notification.Title,
            CreatedAt = message.OccurredAt
        });
        var subscriptions = await database.PushSubscriptions.AsNoTracking()
            .Where(item => item.UserId == message.RecipientUserId!.Value)
            .Select(item => item.Id).ToListAsync(cancellationToken);
        foreach (var subscriptionId in subscriptions)
        {
            database.PushDeliveries.Add(new PushDelivery
            {
                NotificationId = message.EventId,
                SubscriptionId = subscriptionId,
                NextAttempt = timeProvider.GetUtcNow()
            });
        }
        database.ProcessedDomainEvents.Add(new ProcessedDomainEvent
        {
            Id = message.EventId,
            ProcessedAt = timeProvider.GetUtcNow()
        });
        await database.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    private static ReviewRequestNotification ParseNotification(DomainEventEnvelope message)
    {
        if (message.EventType != DomainEventTypes.ReviewRequested ||
            message.EventId == Guid.Empty || message.AggregateId == Guid.Empty ||
            message.RecipientUserId is not Guid recipientUserId || recipientUserId == Guid.Empty ||
            message.Payload is not JsonElement payload || payload.ValueKind != JsonValueKind.Object ||
            payload.EnumerateObject().Count() != 3 ||
            !payload.TryGetProperty("eventId", out var eventIdValue) ||
            !payload.TryGetProperty("title", out var titleValue) ||
            !payload.TryGetProperty("endsAt", out var endsAtValue) ||
            eventIdValue.ValueKind != JsonValueKind.String ||
            titleValue.ValueKind != JsonValueKind.String ||
            endsAtValue.ValueKind != JsonValueKind.String ||
            !eventIdValue.TryGetGuid(out var eventId) ||
            !endsAtValue.TryGetDateTimeOffset(out var endsAt))
        {
            throw new ArgumentException("The review request event is invalid.", nameof(message));
        }

        var title = titleValue.GetString();
        if (eventId != message.AggregateId || string.IsNullOrWhiteSpace(title) || title.Length > 120)
        {
            throw new ArgumentException("The review request payload is invalid.", nameof(message));
        }

        return new ReviewRequestNotification(message.EventId, eventId, title, endsAt);
    }
}
