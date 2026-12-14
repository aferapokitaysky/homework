using System.Buffers.Binary;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Poruch.Realtime.Data;
using Poruch.Realtime.Hubs;

namespace Poruch.Realtime.Messaging;

public sealed record ParticipationDecisionNotification(
    Guid NotificationId,
    Guid RequestId,
    string Decision,
    DateTimeOffset OccurredAt);

public interface IUserNotificationSender
{
    Task SendAsync(string userId, ParticipationDecisionNotification notification, CancellationToken cancellationToken);
}

public sealed class SignalRUserNotificationSender(IHubContext<EventsHub> hubContext) : IUserNotificationSender
{
    public Task SendAsync(
        string userId,
        ParticipationDecisionNotification notification,
        CancellationToken cancellationToken) =>
        hubContext.Clients.User(userId).SendAsync("ParticipationRequestDecision", notification, cancellationToken);
}

public sealed class ParticipationDecisionNotificationHandler(
    RealtimeDbContext database,
    IUserNotificationSender sender,
    TimeProvider timeProvider)
{
    public async Task<bool> HandleAsync(DomainEventEnvelope message, CancellationToken cancellationToken)
    {
        if (!DomainEventTypes.IsMembershipDecision(message.EventType) ||
            message.EventId == Guid.Empty || message.AggregateId == Guid.Empty ||
            message.RecipientUserId is not Guid recipientUserId || recipientUserId == Guid.Empty)
        {
            throw new ArgumentException("The membership decision event is invalid.", nameof(message));
        }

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

        var decision = message.EventType == DomainEventTypes.MembershipApproved ? "Approved" : "Rejected";
        await sender.SendAsync(
            message.RecipientUserId.Value.ToString(),
            new ParticipationDecisionNotification(message.EventId, message.AggregateId, decision, message.OccurredAt),
            cancellationToken);

        database.ProcessedDomainEvents.Add(new ProcessedDomainEvent
        {
            Id = message.EventId,
            ProcessedAt = timeProvider.GetUtcNow()
        });
        await database.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return true;
    }
}
