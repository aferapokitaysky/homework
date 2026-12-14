using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using RabbitMQ.Client;

namespace Poruch.CoreApi.Infrastructure;

public sealed class RabbitMqOptions
{
    public bool Enabled { get; set; }
    public string Host { get; set; } = "localhost";
    public string Username { get; set; } = "guest";
    public string Password { get; set; } = "guest";
}

public sealed class OutboxPublisherService(
    IServiceScopeFactory scopeFactory,
    IOptions<RabbitMqOptions> options,
    ILogger<OutboxPublisherService> logger,
    TimeProvider timeProvider) : BackgroundService
{
    private const string Exchange = "poruch.domain-events";
    private const int BatchSize = 20;
    private static readonly TimeSpan LeaseDuration = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var settings = options.Value;
        if (!settings.Enabled)
        {
            return;
        }

        var factory = new ConnectionFactory
        {
            HostName = settings.Host,
            UserName = settings.Username,
            Password = settings.Password,
            AutomaticRecoveryEnabled = true,
            NetworkRecoveryInterval = TimeSpan.FromSeconds(5)
        };

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var connection = await factory.CreateConnectionAsync(stoppingToken);
                var channelOptions = new CreateChannelOptions(
                    publisherConfirmationsEnabled: true,
                    publisherConfirmationTrackingEnabled: true);
                await using var channel = await connection.CreateChannelAsync(channelOptions, stoppingToken);
                await channel.ExchangeDeclareAsync(Exchange, ExchangeType.Topic, durable: true, cancellationToken: stoppingToken);
                var returnedMessages = new ConcurrentDictionary<string, string>();
                channel.BasicReturnAsync += (_, returned) =>
                {
                    if (!string.IsNullOrWhiteSpace(returned.BasicProperties.MessageId))
                    {
                        returnedMessages[returned.BasicProperties.MessageId] = returned.ReplyText;
                    }

                    return Task.CompletedTask;
                };

                while (!stoppingToken.IsCancellationRequested)
                {
                    var batch = await ClaimBatchAsync(stoppingToken);
                    if (batch.Count == 0)
                    {
                        await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
                        continue;
                    }

                    foreach (var item in batch)
                    {
                        try
                        {
                            var body = JsonSerializer.SerializeToUtf8Bytes(new EventEnvelope(
                                item.Id,
                                item.EventType,
                                1,
                                item.CreatedAt,
                                item.AggregateId,
                                item.RecipientUserId,
                                ParsePayload(item.Payload)));
                            var properties = new BasicProperties
                            {
                                MessageId = item.Id.ToString("N"),
                                Type = item.EventType,
                                ContentType = "application/json",
                                DeliveryMode = DeliveryModes.Persistent
                            };

                            await channel.BasicPublishAsync(
                                Exchange,
                                item.EventType,
                                mandatory: true,
                                properties,
                                body,
                                stoppingToken);
                            if (returnedMessages.TryRemove(properties.MessageId, out var reason))
                            {
                                throw new InvalidOperationException($"RabbitMQ could not route the event: {reason}");
                            }

                            await MarkPublishedAsync(item.Id, stoppingToken);
                        }
                        catch (Exception exception) when (exception is not OperationCanceledException)
                        {
                            returnedMessages.TryRemove(item.Id.ToString("N"), out _);
                            await ScheduleRetryAsync(item.Id, exception, stoppingToken);
                            logger.LogWarning(
                                "Outbox event {MessageId} could not be published; retry attempt {AttemptCount} is scheduled.",
                                item.Id,
                                item.AttemptCount);
                        }
                    }
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "RabbitMQ outbox publisher is unavailable.");
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    private async Task<List<OutboxEvent>> ClaimBatchAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = timeProvider.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var batch = await db.OutboxEvents.FromSqlInterpolated($"""
                SELECT * FROM outbox_events
                WHERE "PublishedAt" IS NULL
                  AND "NextAttemptAt" <= {now}
                  AND ("LockedUntil" IS NULL OR "LockedUntil" < {now})
                ORDER BY "CreatedAt"
                LIMIT {BatchSize}
                FOR UPDATE SKIP LOCKED
                """)
            .ToListAsync(cancellationToken);

        foreach (var item in batch)
        {
            item.LockedUntil = now.Add(LeaseDuration);
            item.AttemptCount++;
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return batch;
    }

    private async Task MarkPublishedAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.OutboxEvents
            .Where(item => item.Id == id)
            .ExecuteUpdateAsync(update => update
                .SetProperty(item => item.PublishedAt, timeProvider.GetUtcNow())
                .SetProperty(item => item.LockedUntil, (DateTimeOffset?)null)
                .SetProperty(item => item.LastError, (string?)null), cancellationToken);
    }

    private async Task ScheduleRetryAsync(Guid id, Exception exception, CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var item = await db.OutboxEvents.SingleOrDefaultAsync(message => message.Id == id, cancellationToken);
        if (item is null)
        {
            return;
        }

        var delaySeconds = Math.Min(300, Math.Pow(2, Math.Min(item.AttemptCount, 8)));
        item.NextAttemptAt = timeProvider.GetUtcNow().AddSeconds(delaySeconds);
        item.LockedUntil = null;
        item.LastError = exception.GetType().Name;
        await db.SaveChangesAsync(cancellationToken);
    }

    private sealed record EventEnvelope(
        Guid EventId,
        string EventType,
        int SchemaVersion,
        DateTimeOffset OccurredAt,
        Guid AggregateId,
        Guid? RecipientUserId,
        JsonElement? Payload);

    private static JsonElement? ParsePayload(string? payload)
    {
        if (payload is null)
        {
            return null;
        }

        using var document = JsonDocument.Parse(payload);
        return document.RootElement.Clone();
    }
}
