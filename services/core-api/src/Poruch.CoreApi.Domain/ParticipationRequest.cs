namespace Poruch.CoreApi.Domain;

public enum ParticipationStatus
{
    Pending,
    Approved,
    Rejected,
    Withdrawn
}

public sealed class ParticipationRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid EventId { get; set; }
    public Guid UserId { get; set; }
    public ParticipationStatus Status { get; set; } = ParticipationStatus.Pending;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
