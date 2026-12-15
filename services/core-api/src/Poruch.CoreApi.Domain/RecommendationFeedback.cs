namespace Poruch.CoreApi.Domain;

public enum RecommendationFeedbackKind
{
    Interested = 1,
    NotInterested = 2
}

public sealed class RecommendationFeedback
{
    public Guid UserId { get; set; }
    public Guid EventId { get; set; }
    public RecommendationFeedbackKind Feedback { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
