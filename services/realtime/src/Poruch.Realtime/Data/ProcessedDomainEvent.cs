namespace Poruch.Realtime.Data;

public sealed class ProcessedDomainEvent
{
    public Guid Id { get; set; }
    public DateTimeOffset ProcessedAt { get; set; }
}
