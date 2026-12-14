using Poruch.Realtime.Messaging;
using RabbitMQ.Client;

namespace Poruch.Realtime.Tests;

public sealed class EventRetryPolicyTests
{
    [Fact]
    public void MissingRetryHeaderStartsAtZeroAttempts()
    {
        var properties = new BasicProperties { MessageId = Guid.NewGuid().ToString("N") };

        Assert.Equal(0, EventRetryPolicy.GetAttemptCount(properties));
    }

    [Fact]
    public void RetryPropertiesPreserveMessageIdAndIncrementAttemptCount()
    {
        var messageId = Guid.NewGuid().ToString("N");
        var properties = new BasicProperties
        {
            MessageId = messageId,
            Type = "event.cancelled",
            ContentType = "application/json",
            Headers = new Dictionary<string, object?>
            {
                [EventRetryPolicy.HeaderName] = 2,
                ["trace"] = "trace-id"
            }
        };

        var retry = EventRetryPolicy.CreateRetryProperties(properties, 3);

        Assert.Equal(messageId, retry.MessageId);
        Assert.Equal("event.cancelled", retry.Type);
        Assert.Equal(3, EventRetryPolicy.GetAttemptCount(retry));
        Assert.Equal("trace-id", retry.Headers!["trace"]?.ToString());
    }

    [Fact]
    public void RetryAttemptsHaveAFixedUpperBound()
    {
        var properties = new BasicProperties
        {
            Headers = new Dictionary<string, object?>
            {
                [EventRetryPolicy.HeaderName] = EventRetryPolicy.MaximumRetries
            }
        };

        Assert.Equal(5, EventRetryPolicy.GetAttemptCount(properties));
    }
}
