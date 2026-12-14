using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Services;

public sealed class EventCompletionProcessor(AppDbContext db)
{
    public async Task<int> ProcessDueEventsAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var events = await db.Events.FromSqlInterpolated($"""
            SELECT * FROM events
            WHERE "Status" = {(int)EventStatus.Published}
              AND "EndsAt" <= {now}
              AND "CompletionRecordedAt" IS NULL
            ORDER BY "EndsAt", "Id"
            FOR UPDATE SKIP LOCKED
            LIMIT 50
            """).ToListAsync(cancellationToken);

        if (events.Count == 0)
        {
            await transaction.CommitAsync(cancellationToken);
            return 0;
        }

        var eventIds = events.Select(item => item.Id).ToArray();
        var approved = await db.ParticipationRequests.AsNoTracking()
            .Where(item => eventIds.Contains(item.EventId) && item.Status == ParticipationStatus.Approved)
            .Select(item => new { item.EventId, item.UserId })
            .ToListAsync(cancellationToken);

        db.EventReviewEligibilities.AddRange(approved.Select(item => new EventReviewEligibility
        {
            EventId = item.EventId,
            UserId = item.UserId,
            RecordedAt = now
        }));

        foreach (var eventRecord in events)
        {
            eventRecord.CompletionRecordedAt = now;
            db.OutboxEvents.Add(new OutboxEvent
            {
                Id = Guid.NewGuid(),
                EventType = "event.completed",
                AggregateId = eventRecord.Id,
                CreatedAt = now,
                NextAttemptAt = now
            });
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return events.Count;
    }
}

public sealed class EventCompletionWorker(
    IServiceScopeFactory scopeFactory,
    TimeProvider timeProvider,
    ILogger<EventCompletionWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15), timeProvider);
        do
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var processor = scope.ServiceProvider.GetRequiredService<EventCompletionProcessor>();
                await processor.ProcessDueEventsAsync(timeProvider.GetUtcNow(), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "Unable to record completion for due events.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
