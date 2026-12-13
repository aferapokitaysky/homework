using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Poruch.Realtime.Data;

public sealed class RealtimeDbContextFactory : IDesignTimeDbContextFactory<RealtimeDbContext>
{
    public RealtimeDbContext CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<RealtimeDbContext>()
            .UseNpgsql("Host=localhost;Database=poruch_realtime;Username=poruch_realtime;Password=design-time")
            .Options;

        return new RealtimeDbContext(options);
    }
}
