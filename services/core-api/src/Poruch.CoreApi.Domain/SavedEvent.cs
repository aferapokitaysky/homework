namespace Poruch.CoreApi.Domain;

public sealed class SavedEvent
{
    public Guid UserId { get; set; }
    public Guid EventId { get; set; }
    public DateTimeOffset SavedAt { get; set; } = DateTimeOffset.UtcNow;
}
