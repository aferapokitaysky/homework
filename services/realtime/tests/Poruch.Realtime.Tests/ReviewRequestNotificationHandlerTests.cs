using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Poruch.Realtime.Data;
using Poruch.Realtime.Hubs;
using Poruch.Realtime.Messaging;

namespace Poruch.Realtime.Tests;

public sealed class ReviewRequestNotificationHandlerTests
{
    [Fact]
    public async Task RepeatedDeliveryAfterRestartDoesNotSendAgain()
    {
        var databasePath = Path.Combine(Path.GetTempPath(), $"poruch-reviews-{Guid.NewGuid():N}.db");
        var message = CreateMessage(Guid.NewGuid(), Guid.NewGuid());
        var sender = new RecordingNotificationSender();

        try
        {
            await using (var database = await CreateDatabaseAsync(databasePath))
            {
                var handler = new ReviewRequestNotificationHandler(database.Context, sender, TimeProvider.System);
                Assert.True(await handler.HandleAsync(message, CancellationToken.None));
            }

            await using (var database = await CreateDatabaseAsync(databasePath))
            {
                var handler = new ReviewRequestNotificationHandler(database.Context, sender, TimeProvider.System);
                Assert.False(await handler.HandleAsync(message, CancellationToken.None));
                Assert.Single(await database.Context.ProcessedDomainEvents.ToListAsync());
            }

            var delivery = Assert.Single(sender.Deliveries);
            Assert.Equal(message.RecipientUserId!.Value.ToString(), delivery.UserId);
            Assert.Equal(message.EventId, delivery.Notification.NotificationId);
            Assert.Equal(message.AggregateId, delivery.Notification.EventId);
            Assert.Equal("Completed meetup", delivery.Notification.Title);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(databasePath);
        }
    }

    [Fact]
    public async Task FailedSignalRSendLeavesEventAvailableForRetry()
    {
        await using var database = await CreateDatabaseAsync(":memory:");
        var sender = new RecordingNotificationSender { FailFirstDelivery = true };
        var handler = new ReviewRequestNotificationHandler(database.Context, sender, TimeProvider.System);
        var message = CreateMessage(Guid.NewGuid(), Guid.NewGuid());

        await Assert.ThrowsAsync<InvalidOperationException>(() => handler.HandleAsync(message, CancellationToken.None));
        Assert.Empty(await database.Context.ProcessedDomainEvents.ToListAsync());
        Assert.True(await handler.HandleAsync(message, CancellationToken.None));
        Assert.Equal(2, sender.Deliveries.Count);
        Assert.Single(await database.Context.ProcessedDomainEvents.ToListAsync());
    }

    [Fact]
    public async Task SignalRNotificationTargetsRecipientAndContainsOnlyReviewPromptFields()
    {
        var clients = new RecordingHubClients();
        var sender = new SignalRReviewRequestNotificationSender(new RecordingHubContext(clients));
        var notification = new ReviewRequestNotification(
            Guid.NewGuid(), Guid.NewGuid(), "Completed meetup", DateTimeOffset.UtcNow);
        var recipientId = Guid.NewGuid().ToString();

        await sender.SendAsync(recipientId, notification, CancellationToken.None);

        Assert.Equal(recipientId, clients.TargetUserId);
        Assert.Equal("ReviewRequested", clients.Proxy.Method);
        Assert.Same(notification, Assert.Single(clients.Proxy.Arguments));
        Assert.Equal(
            ["NotificationId", "EventId", "Title", "EndsAt"],
            notification.GetType().GetProperties().Select(property => property.Name).ToArray());
    }

    [Fact]
    public async Task PayloadWithLocationOrContactMetadataIsRejected()
    {
        await using var database = await CreateDatabaseAsync(":memory:");
        var handler = new ReviewRequestNotificationHandler(database.Context, new RecordingNotificationSender(), TimeProvider.System);
        var eventId = Guid.NewGuid();
        using var payload = JsonDocument.Parse(JsonSerializer.Serialize(new
        {
            eventId,
            title = "Completed meetup",
            endsAt = DateTimeOffset.UtcNow,
            latitude = 50.45
        }));
        var message = new DomainEventEnvelope(
            Guid.NewGuid(),
            DomainEventTypes.ReviewRequested,
            1,
            DateTimeOffset.UtcNow,
            eventId,
            Guid.NewGuid(),
            payload.RootElement.Clone());

        await Assert.ThrowsAsync<ArgumentException>(() => handler.HandleAsync(message, CancellationToken.None));
        Assert.Empty(await database.Context.ProcessedDomainEvents.ToListAsync());
    }

    private static DomainEventEnvelope CreateMessage(Guid notificationId, Guid recipientId, JsonElement? payload = null)
    {
        var eventId = Guid.NewGuid();
        payload ??= JsonDocument.Parse(JsonSerializer.Serialize(new
        {
            eventId,
            title = "Completed meetup",
            endsAt = DateTimeOffset.UtcNow
        })).RootElement.Clone();

        return new DomainEventEnvelope(
            notificationId,
            DomainEventTypes.ReviewRequested,
            1,
            DateTimeOffset.UtcNow,
            eventId,
            recipientId,
            payload);
    }

    private static async Task<TestDatabase> CreateDatabaseAsync(string databasePath)
    {
        var connection = new SqliteConnection(databasePath == ":memory:"
            ? "Data Source=:memory:"
            : $"Data Source={databasePath}");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<RealtimeDbContext>().UseSqlite(connection).Options;
        var database = new RealtimeDbContext(options);
        await database.Database.EnsureCreatedAsync();
        return new TestDatabase(database, connection);
    }

    private sealed class RecordingNotificationSender : IReviewRequestNotificationSender
    {
        public List<(string UserId, ReviewRequestNotification Notification)> Deliveries { get; } = [];
        public bool FailFirstDelivery { get; init; }

        public Task SendAsync(string userId, ReviewRequestNotification notification, CancellationToken cancellationToken)
        {
            Deliveries.Add((userId, notification));
            if (FailFirstDelivery && Deliveries.Count == 1)
            {
                throw new InvalidOperationException("SignalR send failed.");
            }

            return Task.CompletedTask;
        }
    }

    private sealed class RecordingHubContext(RecordingHubClients clients) : IHubContext<EventsHub>
    {
        public IHubClients Clients => clients;
        public IGroupManager Groups => throw new NotSupportedException();
    }

    private sealed class RecordingHubClients : IHubClients
    {
        public string? TargetUserId { get; private set; }
        public RecordingClientProxy Proxy { get; } = new();
        public IClientProxy All => throw new NotSupportedException();
        public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => throw new NotSupportedException();
        public IClientProxy Client(string connectionId) => throw new NotSupportedException();
        public IClientProxy Clients(IReadOnlyList<string> connectionIds) => throw new NotSupportedException();
        public IClientProxy Group(string groupName) => throw new NotSupportedException();
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => throw new NotSupportedException();
        public IClientProxy Groups(IReadOnlyList<string> groupNames) => throw new NotSupportedException();

        public IClientProxy User(string userId)
        {
            TargetUserId = userId;
            return Proxy;
        }

        public IClientProxy Users(IReadOnlyList<string> userIds) => throw new NotSupportedException();
    }

    private sealed class RecordingClientProxy : IClientProxy
    {
        public string? Method { get; private set; }
        public object?[] Arguments { get; private set; } = [];

        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
        {
            Method = method;
            Arguments = args;
            return Task.CompletedTask;
        }
    }

    private sealed class TestDatabase(RealtimeDbContext context, SqliteConnection connection) : IAsyncDisposable
    {
        public RealtimeDbContext Context => context;

        public async ValueTask DisposeAsync()
        {
            await context.DisposeAsync();
            await connection.DisposeAsync();
        }
    }
}
