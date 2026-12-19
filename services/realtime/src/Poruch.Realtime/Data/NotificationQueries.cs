using Microsoft.EntityFrameworkCore;

namespace Poruch.Realtime.Data;

public static class NotificationQueries
{
    public static Task<int> CountUnreadAsync(RealtimeDbContext database, Guid userId, CancellationToken cancellationToken) =>
        database.Notifications.CountAsync(item => item.UserId == userId && item.ReadAt == null, cancellationToken);
}
