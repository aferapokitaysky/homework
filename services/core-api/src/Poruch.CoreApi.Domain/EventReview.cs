namespace Poruch.CoreApi.Domain;

public enum EventReviewVisibility
{
    Private,
    Public
}

public enum EventReviewModerationStatus
{
    Pending,
    Approved,
    Rejected
}

public sealed class EventReview
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid EventId { get; set; }
    public Guid UserId { get; set; }
    public int EventRating { get; set; }
    public int OrganizerRating { get; set; }
    public string? Comment { get; set; }
    public EventReviewVisibility Visibility { get; set; } = EventReviewVisibility.Private;
    public EventReviewModerationStatus ModerationStatus { get; set; } = EventReviewModerationStatus.Pending;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? ModeratorId { get; set; }
    public DateTimeOffset? ModeratedAt { get; set; }
}

public sealed class EventReviewEligibility
{
    public Guid EventId { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset RecordedAt { get; set; }
}
