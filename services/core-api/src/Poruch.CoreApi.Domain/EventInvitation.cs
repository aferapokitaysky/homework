namespace Poruch.CoreApi.Domain;

public enum EventInvitationStatus
{
    Pending,
    Accepted,
    Declined
}

public sealed class EventInvitation
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid EventId { get; set; }
    public Guid InviterId { get; set; }
    public Guid InviteeId { get; set; }
    public EventInvitationStatus Status { get; set; } = EventInvitationStatus.Pending;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
