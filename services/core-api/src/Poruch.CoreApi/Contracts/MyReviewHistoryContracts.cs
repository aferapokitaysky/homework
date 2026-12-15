using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Contracts;

public sealed record MyEventReviewResponse(
    Guid Id,
    Guid EventId,
    string Title,
    string Category,
    DateTimeOffset StartsAt,
    int EventRating,
    int OrganizerRating,
    string? Comment,
    EventReviewVisibility Visibility,
    EventReviewModerationStatus ModerationStatus,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);
