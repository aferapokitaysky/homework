using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Poruch.Realtime.Data;

namespace Poruch.Realtime.Tests;

public sealed class NotificationQueriesTests
{
    [Fact]
    public async Task CountsOnlyUnreadNotificationsForOwnerAcrossAllPages()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<RealtimeDbContext>().UseSqlite(connection).Options;
        await using var database = new RealtimeDbContext(options);
        await database.Database.EnsureCreatedAsync();
        var owner = Guid.NewGuid();
        database.Notifications.AddRange(Enumerable.Range(0, 105).Select(_ => new UserNotification
        {
            Id = Guid.NewGuid(), UserId = owner, Kind = "approved", CreatedAt = DateTimeOffset.UtcNow
        }));
        database.Notifications.Add(new UserNotification
        {
            Id = Guid.NewGuid(), UserId = owner, Kind = "approved", ReadAt = DateTimeOffset.UtcNow
        });
        database.Notifications.Add(new UserNotification
        {
            Id = Guid.NewGuid(), UserId = Guid.NewGuid(), Kind = "approved"
        });
        await database.SaveChangesAsync();
        Assert.Equal(105, await NotificationQueries.CountUnreadAsync(database, owner, CancellationToken.None));
    }
}
