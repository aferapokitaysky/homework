using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Options;
using Poruch.Realtime.Hubs;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace Poruch.Realtime.Messaging;

public sealed class EventCancellationConsumerService(
    IOptions<RabbitMqOptions> options,
    IHubContext<EventsHub> hubContext,
    RoomConnectionRegistry registry,
    ILogger<EventCancellationConsumerService> logger) : BackgroundService
{
    private const string Exchange = "poruch.domain-events";
    private const string DeadLetterExchange = "poruch.domain-events.dead";
    private const string DeadLetterQueue = "poruch.realtime.dead-letter";
    private const string EventType = "event.cancelled";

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
        var queueName = $"poruch.realtime.{Environment.MachineName}.{Environment.ProcessId}";

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var connection = await factory.CreateConnectionAsync(stoppingToken);
                await using var channel = await connection.CreateChannelAsync(cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync(Exchange, ExchangeType.Topic, durable: true, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync(DeadLetterExchange, ExchangeType.Direct, durable: true, cancellationToken: stoppingToken);
                await channel.QueueDeclareAsync(
                    DeadLetterQueue,
                    durable: true,
                    exclusive: false,
                    autoDelete: false,
                    cancellationToken: stoppingToken);
                await channel.QueueBindAsync(DeadLetterQueue, DeadLetterExchange, EventType, cancellationToken: stoppingToken);

                await channel.QueueDeclareAsync(
                    queue: queueName,
                    durable: true,
                    exclusive: false,
                    autoDelete: false,
                    arguments: new Dictionary<string, object?>
                    {
                        ["x-dead-letter-exchange"] = DeadLetterExchange,
                        ["x-dead-letter-routing-key"] = EventType,
                        ["x-expires"] = 86_400_000
                    },
                    cancellationToken: stoppingToken);
                await channel.QueueBindAsync(queueName, Exchange, EventType, cancellationToken: stoppingToken);

                var consumer = new AsyncEventingBasicConsumer(channel);
                consumer.ReceivedAsync += async (_, delivery) =>
                {
                    var body = delivery.Body.ToArray();
                    try
                    {
                        var message = JsonSerializer.Deserialize<EventEnvelope>(body);
                        var hasMessageId = Guid.TryParse(delivery.BasicProperties.MessageId, out var messageId);
                        if (message is null || message.EventId == Guid.Empty ||
                            message.AggregateId == Guid.Empty || !hasMessageId || message.EventId != messageId ||
                            message.EventType != EventType || message.SchemaVersion != 1)
                        {
                            await channel.BasicRejectAsync(delivery.DeliveryTag, requeue: false, stoppingToken);
                            return;
                        }

                        await registry.RevokeEventAsync(message.AggregateId, hubContext.Groups, stoppingToken);
                        await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, stoppingToken);
                    }
                    catch (JsonException exception)
                    {
                        logger.LogWarning(exception, "Invalid event cancellation message was sent to the dead-letter queue.");
                        await channel.BasicRejectAsync(delivery.DeliveryTag, requeue: false, stoppingToken);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException)
                    {
                        logger.LogError(exception, "Event cancellation message could not be processed.");
                        await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
                        await channel.BasicNackAsync(delivery.DeliveryTag, multiple: false, requeue: true, stoppingToken);
                    }
                };

                await channel.BasicQosAsync(prefetchSize: 0, prefetchCount: 1, global: false, stoppingToken);
                await channel.BasicConsumeAsync(queueName, autoAck: false, consumer, stoppingToken);
                await Task.Delay(Timeout.InfiniteTimeSpan, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "RabbitMQ event cancellation consumer is unavailable.");
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    private sealed record EventEnvelope(
        Guid EventId,
        string EventType,
        int SchemaVersion,
        DateTimeOffset OccurredAt,
        Guid AggregateId);
}

public sealed class RabbitMqOptions
{
    public bool Enabled { get; set; }
    public string Host { get; set; } = "localhost";
    public string Username { get; set; } = "guest";
    public string Password { get; set; } = "guest";
}
