namespace Poruch.CoreApi.Domain;

public sealed class EventDemand
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string TitleKey { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string CategoryKey { get; set; } = string.Empty;
    public string City { get; set; } = string.Empty;
    public string CityKey { get; set; } = string.Empty;
    public Guid CreatedByUserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class EventDemandVote
{
    public Guid EventDemandId { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
