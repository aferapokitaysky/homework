using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Tests;

public sealed class EventRecordTests
{
    [Fact]
    public void IsValidAcceptsFutureEventWithinCoordinateRange()
    {
        var now = DateTimeOffset.UtcNow;
        var item = new EventRecord
        {
            Title = "Open-air concert",
            Description = "Music in the park",
            Category = "music",
            StartsAt = now.AddDays(1),
            EndsAt = now.AddDays(1).AddHours(2),
            Capacity = 80,
            PublicLatitude = 50.45,
            PublicLongitude = 30.52
        };

        Assert.True(item.IsValid(now));
    }

    [Fact]
    public void IsValidRejectsPastEventAndInvalidCoordinates()
    {
        var now = DateTimeOffset.UtcNow;
        var item = new EventRecord
        {
            Title = "Event",
            Category = "meetup",
            StartsAt = now.AddHours(-1),
            EndsAt = now.AddHours(1),
            Capacity = 10,
            PublicLatitude = 91,
            PublicLongitude = 181
        };

        Assert.False(item.IsValid(now));
    }
}
