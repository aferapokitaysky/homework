using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Options;
using Poruch.Realtime.Hubs;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace Poruch.Realtime.Messaging;

public sealed class DomainEventConsumerService(
    IOptions<RabbitMqOptions> options,
    IHubContext<EventsHub> hubContext,
    RoomConnectionRegistry registry,
    IServiceScopeFactory scopeFactory,
    ILogger<DomainEventConsumerService> logger) : BackgroundService
{
    private const string Exchange = "poruch.domain-events";
    private const string DeadLetterExchange = "poruch.domain-events.dead";
    private const string DeadLetterQueue = "poruch.realtime.dead-letter.v4";
    private const string RetryExchange = "poruch.domain-events.retry";
    private const string RetryDeliveryExchange = "poruch.domain-events.retry-delivery";
    private const string OverflowPolicy = "reject-publish";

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
            NetworkRecoveryInterval = TimeSpan.FromSeconds(5),
            ConsumerDispatchConcurrency = 1
        };
        var instanceId = ResolveInstanceId();
        var queueName = $"poruch.realtime.{instanceId}.v4";
        var retryQueue = $"{queueName}.retry";
        var returnedMessages = new ConcurrentDictionary<string, string>();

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
                await channel.ExchangeDeclareAsync(DeadLetterExchange, ExchangeType.Direct, durable: true, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync(RetryExchange, ExchangeType.Direct, durable: true, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync(RetryDeliveryExchange, ExchangeType.Direct, durable: true, cancellationToken: stoppingToken);
                channel.BasicReturnAsync += (_, returned) =>
                {
                    if (!string.IsNullOrWhiteSpace(returned.BasicProperties.MessageId))
                    {
                        returnedMessages[returned.BasicProperties.MessageId] = returned.ReplyText;
                    }

                    return Task.CompletedTask;
                };
                await channel.QueueDeclareAsync(
                    DeadLetterQueue,
                    durable: true,
                    exclusive: false,
                    autoDelete: false,
                    arguments: new Dictionary<string, object?>
                    {
                        ["x-message-ttl"] = 604_800_000,
                        ["x-max-length"] = 10_000,
                        ["x-overflow"] = OverflowPolicy
                    },
                    cancellationToken: stoppingToken);
                foreach (var eventType in DomainEventTypes.Supported)
                {
                    await channel.QueueBindAsync(DeadLetterQueue, DeadLetterExchange, eventType, cancellationToken: stoppingToken);
                }
                await channel.QueueBindAsync(DeadLetterQueue, DeadLetterExchange, "event.invalid", cancellationToken: stoppingToken);
                await DeclareRetryQueueAsync(channel, retryQueue, queueName, stoppingToken);

                await channel.QueueDeclareAsync(
                    queue: queueName,
                    durable: true,
                    exclusive: false,
                    autoDelete: false,
                    arguments: new Dictionary<string, object?>
                    {
                        ["x-expires"] = 3_600_000,
                        ["x-message-ttl"] = 604_800_000,
                        ["x-max-length"] = 10_000,
                        ["x-overflow"] = OverflowPolicy
                    },
                    cancellationToken: stoppingToken);
                foreach (var eventType in DomainEventTypes.Supported)
                {
                    await channel.QueueBindAsync(queueName, Exchange, eventType, cancellationToken: stoppingToken);
                }
                await channel.QueueBindAsync(queueName, RetryDeliveryExchange, queueName, cancellationToken: stoppingToken);

                var consumer = new AsyncEventingBasicConsumer(channel);
                consumer.ReceivedAsync += async (_, delivery) =>
                {
                    var body = delivery.Body.ToArray();
                    try
                    {
                        var message = JsonSerializer.Deserialize<DomainEventEnvelope>(body);
                        var hasMessageId = Guid.TryParse(delivery.BasicProperties.MessageId, out var messageId);
                        var hasRecipient = message?.RecipientUserId is Guid recipientUserId && recipientUserId != Guid.Empty;
                        if (message is null || message.EventId == Guid.Empty ||
                            message.AggregateId == Guid.Empty || !hasMessageId || message.EventId != messageId ||
                            message.EventType != delivery.BasicProperties.Type || message.SchemaVersion != 1 ||
                            !DomainEventTypes.Supported.Contains(message.EventType) ||
                            (DomainEventTypes.RequiresRecipient(message.EventType)
                                ? !hasRecipient
                                : message.RecipientUserId is not null))
                        {
                            await SendToDeadLetterAsync(channel, delivery, body, "Invalid event envelope.", returnedMessages, stoppingToken);
                            return;
                        }

                        if (message.EventType == DomainEventTypes.EventCancelled)
                        {
                            await registry.RevokeEventAsync(message.AggregateId, hubContext.Groups, stoppingToken);
                        }
                        else if (message.EventType == DomainEventTypes.MembershipRevoked)
                        {
                            await registry.RevokeMembershipAsync(
                                message.AggregateId,
                                message.RecipientUserId!.Value.ToString(),
                                hubContext.Groups,
                                stoppingToken);
                        }
                        else if (message.EventType == DomainEventTypes.ReviewRequested)
                        {
                            await using var scope = scopeFactory.CreateAsyncScope();
                            var handler = scope.ServiceProvider.GetRequiredService<ReviewRequestNotificationHandler>();
                            await handler.HandleAsync(message, stoppingToken);
                        }
                        else
                        {
                            await using var scope = scopeFactory.CreateAsyncScope();
                            var handler = scope.ServiceProvider.GetRequiredService<ParticipationDecisionNotificationHandler>();
                            await handler.HandleAsync(message, stoppingToken);
                        }
                        await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, stoppingToken);
                    }
                    catch (JsonException exception)
                    {
                        logger.LogWarning(exception, "Invalid domain event was sent to the dead-letter queue.");
                        await SendToDeadLetterAsync(channel, delivery, body, "Invalid JSON.", returnedMessages, stoppingToken);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException)
                    {
                        var attempts = EventRetryPolicy.GetAttemptCount(delivery.BasicProperties);
                        if (attempts >= EventRetryPolicy.MaximumRetries)
                        {
                            logger.LogError(
                                exception,
                                "Event cancellation message {MessageId} failed after {RetryCount} retries and was sent to the dead-letter queue.",
                                delivery.BasicProperties.MessageId,
                                attempts);
                            await SendToDeadLetterAsync(channel, delivery, body, "Retry limit exceeded.", returnedMessages, stoppingToken);
                            return;
                        }

                        var properties = EventRetryPolicy.CreateRetryProperties(delivery.BasicProperties, attempts + 1);
                        try
                        {
                            await DeclareRetryQueueAsync(channel, retryQueue, queueName, stoppingToken);
                            await channel.BasicPublishAsync(
                                RetryExchange,
                                queueName,
                                mandatory: true,
                                properties,
                                body,
                                stoppingToken);
                            if (returnedMessages.TryRemove(properties.MessageId ?? string.Empty, out var reason))
                            {
                                throw new InvalidOperationException($"RabbitMQ could not route the retry event: {reason}");
                            }

                            await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, stoppingToken);
                        }
                        catch (Exception retryException) when (retryException is not OperationCanceledException)
                        {
                            ClearReturnedMessage(returnedMessages, properties.MessageId ?? string.Empty);
                            logger.LogError(retryException, "Retry event could not be queued; the original message will be requeued.");
                            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
                            await channel.BasicNackAsync(delivery.DeliveryTag, multiple: false, requeue: true, stoppingToken);
                        }
                    }
                };

                await channel.BasicQosAsync(prefetchSize: 0, prefetchCount: 1, global: false, cancellationToken: stoppingToken);
                await channel.BasicConsumeAsync(queueName, autoAck: false, consumer, stoppingToken);
                await Task.Delay(Timeout.InfiniteTimeSpan, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "RabbitMQ domain event consumer is unavailable.");
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    private static string ResolveInstanceId()
    {
        var identity = Environment.GetEnvironmentVariable("POD_NAME");
        if (string.IsNullOrWhiteSpace(identity))
        {
            identity = Environment.GetEnvironmentVariable("HOSTNAME");
        }

        if (string.IsNullOrWhiteSpace(identity))
        {
            identity = $"{Environment.MachineName}.{Environment.ProcessId}";
        }

        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(identity.Trim()));
        return Convert.ToHexString(hash.AsSpan(0, 8)).ToLowerInvariant();
    }

    private static async Task DeclareRetryQueueAsync(
        IChannel channel,
        string retryQueue,
        string queueName,
        CancellationToken cancellationToken)
    {
        await channel.QueueDeclareAsync(
            retryQueue,
            durable: true,
            exclusive: false,
            autoDelete: false,
            arguments: new Dictionary<string, object?>
            {
                ["x-queue-type"] = "quorum",
                ["x-dead-letter-strategy"] = "at-least-once",
                ["x-message-ttl"] = 1_000,
                ["x-max-length"] = 10_000,
                ["x-overflow"] = OverflowPolicy,
                ["x-expires"] = 3_600_000,
                ["x-dead-letter-exchange"] = RetryDeliveryExchange,
                ["x-dead-letter-routing-key"] = queueName
            },
            cancellationToken: cancellationToken);
        await channel.QueueBindAsync(retryQueue, RetryExchange, queueName, cancellationToken: cancellationToken);
    }

    private static void ClearReturnedMessage(ConcurrentDictionary<string, string> returnedMessages, string messageId)
    {
        returnedMessages.TryRemove(messageId, out var _);
    }

    private async Task SendToDeadLetterAsync(
        IChannel channel,
        BasicDeliverEventArgs delivery,
        ReadOnlyMemory<byte> body,
        string reason,
        ConcurrentDictionary<string, string> returnedMessages,
        CancellationToken cancellationToken)
    {
        var properties = EventRetryPolicy.CreateRetryProperties(delivery.BasicProperties, EventRetryPolicy.GetAttemptCount(delivery.BasicProperties));
        properties.Headers!["poruch-dead-letter-reason"] = reason;
        var routingKey = DomainEventTypes.Supported.Contains(delivery.BasicProperties.Type ?? string.Empty)
            ? delivery.BasicProperties.Type!
            : "event.invalid";

        try
        {
            await channel.BasicPublishAsync(DeadLetterExchange, routingKey, mandatory: true, properties, body, cancellationToken);
            if (returnedMessages.TryRemove(properties.MessageId ?? string.Empty, out var routeError))
            {
                throw new InvalidOperationException($"RabbitMQ could not route the dead-letter event: {routeError}");
            }

            await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            returnedMessages.TryRemove(properties.MessageId ?? string.Empty, out _);
            logger.LogError(exception, "Dead-letter event could not be queued; the original message will be requeued.");
            await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken);
            await channel.BasicNackAsync(delivery.DeliveryTag, multiple: false, requeue: true, cancellationToken);
        }
    }

}

internal static class EventRetryPolicy
{
    public const string HeaderName = "poruch-retry-count";
    public const int MaximumRetries = 5;

    public static int GetAttemptCount(IReadOnlyBasicProperties properties)
    {
        if (properties.Headers is null || !properties.Headers.TryGetValue(HeaderName, out var value) ||
            !int.TryParse(value?.ToString(), out var attempts))
        {
            return 0;
        }

        return Math.Max(0, attempts);
    }

    public static BasicProperties CreateRetryProperties(IReadOnlyBasicProperties properties, int attempts)
    {
        var headers = properties.Headers is null
            ? new Dictionary<string, object?>()
            : new Dictionary<string, object?>(properties.Headers);
        headers[HeaderName] = attempts;

        return new BasicProperties
        {
            MessageId = properties.MessageId,
            Type = properties.Type,
            ContentType = properties.ContentType,
            DeliveryMode = DeliveryModes.Persistent,
            Headers = headers
        };
    }
}

public sealed class RabbitMqOptions
{
    public bool Enabled { get; set; }
    public string Host { get; set; } = "localhost";
    public string Username { get; set; } = "guest";
    public string Password { get; set; } = "guest";
}
