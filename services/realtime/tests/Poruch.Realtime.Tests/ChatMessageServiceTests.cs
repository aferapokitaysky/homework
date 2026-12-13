using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Poruch.Realtime.Data;
using Poruch.Realtime.Messaging;
using Poruch.Realtime.Membership;
using Poruch.Realtime.RateLimiting;

namespace Poruch.Realtime.Tests;

public sealed class ChatMessageServiceTests
{
    private static readonly Guid EventId = Guid.NewGuid();
    private static readonly Guid ClientMessageId = Guid.NewGuid();

    [Fact]
    public async Task DeniedMembershipNeverConsumesRateLimitOrStoresMessage()
    {
        await using var testDatabase = await CreateDatabaseAsync();
        var database = testDatabase.Context;
        var membership = new MembershipStub(false);
        var rateLimiter = new RateLimiterStub(true);
        var service = CreateService(database, membership, rateLimiter);

        await Assert.ThrowsAsync<ChatMembershipDeniedException>(() => SendAsync(service));

        Assert.Equal(1, membership.Calls);
        Assert.Equal(0, rateLimiter.Calls);
        Assert.Equal(0, await database.Messages.CountAsync());
    }

    [Fact]
    public async Task RateLimitDenialNeverStoresMessage()
    {
        await using var testDatabase = await CreateDatabaseAsync();
        var database = testDatabase.Context;
        var rateLimiter = new RateLimiterStub(false);
        var service = CreateService(database, new MembershipStub(true), rateLimiter);

        await Assert.ThrowsAsync<ChatMessageRateLimitException>(() => SendAsync(service));

        Assert.Equal(1, rateLimiter.Calls);
        Assert.Equal(0, await database.Messages.CountAsync());
    }

    [Fact]
    public async Task RepeatedClientMessageIdReturnsOriginalWithoutAnotherRateToken()
    {
        await using var testDatabase = await CreateDatabaseAsync();
        var database = testDatabase.Context;
        var rateLimiter = new RateLimiterStub(true);
        var service = CreateService(database, new MembershipStub(true), rateLimiter);

        var first = await SendAsync(service);
        var second = await SendAsync(service);

        Assert.True(first.Created);
        Assert.False(second.Created);
        Assert.Equal(first.Message.Id, second.Message.Id);
        Assert.Equal(1, rateLimiter.Calls);
        Assert.Equal(1, await database.Messages.CountAsync());
    }

    [Fact]
    public async Task MessageLimitUsesUtf8BytesAndRunsBeforeMembershipCall()
    {
        await using var testDatabase = await CreateDatabaseAsync();
        var database = testDatabase.Context;
        var membership = new MembershipStub(true);
        var service = CreateService(database, membership, new RateLimiterStub(true));

        await Assert.ThrowsAsync<ChatMessageValidationException>(() => SendAsync(service, new string('я', 2049)));

        Assert.Equal(0, membership.Calls);
    }

    private static async Task<TestDatabase> CreateDatabaseAsync()
    {
        var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<RealtimeDbContext>()
            .UseSqlite(connection)
            .Options;
        var database = new RealtimeDbContext(options);
        await database.Database.EnsureCreatedAsync();
        return new TestDatabase(database, connection);
    }

    private static ChatMessageService CreateService(
        RealtimeDbContext database,
        MembershipStub membership,
        RateLimiterStub rateLimiter)
    {
        return new ChatMessageService(membership, rateLimiter, new ChatMessageStore(database));
    }

    private static Task<(ChatMessage Message, bool Created)> SendAsync(
        ChatMessageService service,
        string content = "Hello")
    {
        return service.SendAsync(
            EventId,
            "user-7",
            "user-jwt",
            ClientMessageId,
            content,
            CancellationToken.None);
    }

    private sealed class MembershipStub(bool allowed) : ICoreMembershipClient
    {
        public int Calls { get; private set; }

        public Task<bool> IsMemberAsync(
            Guid eventId,
            string userId,
            string? bearerToken,
            CancellationToken cancellationToken)
        {
            Calls++;
            Assert.Equal(EventId, eventId);
            Assert.Equal("user-7", userId);
            Assert.Equal("user-jwt", bearerToken);
            return Task.FromResult(allowed);
        }
    }

    private sealed class RateLimiterStub(bool allowed) : IMessageRateLimiter
    {
        public int Calls { get; private set; }

        public Task<bool> TryAcquireAsync(string userId, CancellationToken cancellationToken)
        {
            Calls++;
            Assert.Equal("user-7", userId);
            return Task.FromResult(allowed);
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
