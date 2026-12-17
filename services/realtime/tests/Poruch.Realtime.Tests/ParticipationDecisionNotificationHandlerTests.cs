using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Poruch.Realtime.Data;
using Poruch.Realtime.Hubs;
using Poruch.Realtime.Messaging;

namespace Poruch.Realtime.Tests;

public sealed class ParticipationDecisionNotificationHandlerTests
{
    [Theory]
    [InlineData("valid")]
    [InlineData("invalid")]
    [InlineData("missing")]
    public async Task StoresEventIdOnlyWhenPayloadContainsValidId(string scenario)
    {
        await using var database = await CreateDatabaseAsync(":memory:");
        var eventId = Guid.NewGuid();
        JsonElement? payload = scenario switch
        {
            "valid" => JsonSerializer.SerializeToElement(new { eventId }),
            "invalid" => JsonSerializer.SerializeToElement(new { eventId = "invalid" }),
            _ => null
        };
        var message = CreateMessage(Guid.NewGuid(), Guid.NewGuid()) with { Payload = payload };
        var handler = new ParticipationDecisionNotificationHandler(database.Context, new RecordingNotificationSender(), TimeProvider.System);

        Assert.True(await handler.HandleAsync(message, CancellationToken.None));
        var stored = Assert.Single(await database.Context.Notifications.ToListAsync());
        Assert.Equal(scenario == "valid" ? eventId : null, stored.EventId);
        Assert.Equal(message.AggregateId, stored.TargetId);
    }

    [Fact]
    public async Task RepeatedDeliveryAfterHandlerRestartDoesNotSendAgain()
    {
        var databasePath = Path.Combine(Path.GetTempPath(), $"poruch-realtime-{Guid.NewGuid():N}.db");
        var notificationId = Guid.NewGuid();
        var recipientId = Guid.NewGuid();
        var sender = new RecordingNotificationSender();

        try
        {
            await using (var database = await CreateDatabaseAsync(databasePath))
            {
                var handler = new ParticipationDecisionNotificationHandler(database.Context, sender, TimeProvider.System);
                Assert.True(await handler.HandleAsync(CreateMessage(notificationId, recipientId), CancellationToken.None));
            }

            await using (var restartedDatabase = await CreateDatabaseAsync(databasePath))
            {
                var restartedHandler = new ParticipationDecisionNotificationHandler(
                    restartedDatabase.Context,
                    sender,
                    TimeProvider.System);
                Assert.False(await restartedHandler.HandleAsync(
                    CreateMessage(notificationId, recipientId),
                    CancellationToken.None));
                Assert.Single(await restartedDatabase.Context.ProcessedDomainEvents.ToListAsync());
                var stored = Assert.Single(await restartedDatabase.Context.Notifications.ToListAsync());
                Assert.Equal(notificationId, stored.Id);
                Assert.Equal(recipientId, stored.UserId);
                Assert.Equal("approved", stored.Kind);
                Assert.Null(stored.ReadAt);
            }

            var delivered = Assert.Single(sender.Deliveries);
            Assert.Equal(recipientId.ToString(), delivered.UserId);
            Assert.Equal(notificationId, delivered.Notification.NotificationId);
            Assert.Equal("Approved", delivered.Notification.Decision);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(databasePath);
        }
    }

    [Fact]
    public async Task FailedSignalRSendLeavesEventUnprocessedForRabbitRetry()
    {
        await using var testDatabase = await CreateDatabaseAsync(":memory:");
        var database = testDatabase.Context;
        var sender = new RecordingNotificationSender { FailFirstDelivery = true };
        var handler = new ParticipationDecisionNotificationHandler(database, sender, TimeProvider.System);
        var message = CreateMessage(Guid.NewGuid(), Guid.NewGuid());

        await Assert.ThrowsAsync<InvalidOperationException>(() => handler.HandleAsync(message, CancellationToken.None));

        Assert.Empty(await database.ProcessedDomainEvents.ToListAsync());
        Assert.True(await handler.HandleAsync(message, CancellationToken.None));
        Assert.Equal(2, sender.Deliveries.Count);
        Assert.Single(await database.ProcessedDomainEvents.ToListAsync());
    }

    [Fact]
    public async Task SignalRNotifierTargetsUserAndSendsOnlyDecisionFields()
    {
        var clients = new RecordingHubClients();
        var sender = new SignalRUserNotificationSender(new RecordingHubContext(clients));
        var notification = new ParticipationDecisionNotification(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Rejected",
            DateTimeOffset.UtcNow);
        var recipientId = Guid.NewGuid().ToString();

        await sender.SendAsync(recipientId, notification, CancellationToken.None);

        Assert.Equal(recipientId, clients.TargetUserId);
        Assert.Equal("ParticipationRequestDecision", clients.Proxy.Method);
        Assert.Same(notification, Assert.Single(clients.Proxy.Arguments));
    }

    private static DomainEventEnvelope CreateMessage(Guid notificationId, Guid recipientId) => new(
        notificationId,
        DomainEventTypes.MembershipApproved,
        1,
        DateTimeOffset.UtcNow,
        Guid.NewGuid(),
        recipientId);

    private static async Task<TestDatabase> CreateDatabaseAsync(string databasePath)
    {
        var connection = new SqliteConnection(databasePath == ":memory:"
            ? "Data Source=:memory:"
            : $"Data Source={databasePath}");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<RealtimeDbContext>()
            .UseSqlite(connection)
            .Options;
        var database = new RealtimeDbContext(options);
        await database.Database.EnsureCreatedAsync();
        return new TestDatabase(database, connection);
    }

    private sealed class RecordingNotificationSender : IUserNotificationSender
    {
        public List<(string UserId, ParticipationDecisionNotification Notification)> Deliveries { get; } = [];
        public bool FailFirstDelivery { get; init; }

        public Task SendAsync(
            string userId,
            ParticipationDecisionNotification notification,
            CancellationToken cancellationToken)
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
