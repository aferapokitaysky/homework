namespace Poruch.CoreApi.Domain;

public enum EventVisibility
{
    Public,
    Private
}

public enum EventStatus
{
    Published,
    Cancelled
}

public sealed class EventRecord
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OrganizerId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string? Venue { get; set; }
    public string? CoverObjectKey { get; set; }
    public Guid[] GalleryPhotoIds { get; set; } = [];
    public DateTimeOffset StartsAt { get; set; }
    public DateTimeOffset EndsAt { get; set; }
    public EventVisibility Visibility { get; set; }
    public EventStatus Status { get; set; } = EventStatus.Published;
    public int Capacity { get; set; }
    public double PublicLatitude { get; set; }
    public double PublicLongitude { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletionRecordedAt { get; set; }

    public bool IsValid(DateTimeOffset now, bool allowStarted = false) =>
        !string.IsNullOrWhiteSpace(Title) && Title.Length <= 120 &&
        Description.Length <= 5000 && ValidCategory(Category) &&
        (Venue is null || Venue.Length <= 120) &&
        (allowStarted || StartsAt > now) && EndsAt > StartsAt && Capacity is >= 1 and <= 10000 &&
        PublicLatitude is >= -90 and <= 90 && PublicLongitude is >= -180 and <= 180;

    private static bool ValidCategory(string category) =>
        category is "music" or "sport" or "it" or "food" or "art" or "gathering" or "party" or "festival" or "social";
}
