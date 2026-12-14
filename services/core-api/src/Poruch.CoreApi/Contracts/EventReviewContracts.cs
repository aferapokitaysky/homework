using System.ComponentModel.DataAnnotations;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Contracts;

public sealed record UpsertEventReviewRequest(
    [param: Range(1, 5)] int EventRating,
    [param: Range(1, 5)] int OrganizerRating,
    [param: MaxLength(2000)] string? Comment = null,
    EventReviewVisibility Visibility = EventReviewVisibility.Private);

public sealed record EventReviewResponse(
    Guid Id,
    Guid EventId,
    Guid UserId,
    string DisplayName,
    int EventRating,
    int OrganizerRating,
    string? Comment,
    EventReviewVisibility Visibility,
    EventReviewModerationStatus ModerationStatus,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record PublicEventReviewResponse(
    Guid Id,
    Guid UserId,
    string DisplayName,
    int EventRating,
    int OrganizerRating,
    string? Comment,
    DateTimeOffset CreatedAt);

public sealed record EventReviewsResponse(
    IReadOnlyList<PublicEventReviewResponse> Items,
    int Page,
    int PageSize,
    int Total,
    double? EventRatingAverage,
    int EventRatingCount,
    double? OrganizerRatingAverage,
    int OrganizerRatingCount);

public sealed record PendingEventReviewResponse(
    Guid EventId,
    string Title,
    string Category,
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt,
    string? Venue);

public sealed record ModerateEventReviewRequest(
    [param: Required] EventReviewModerationStatus Status);

public sealed record EventReviewModerationResponse(
    Guid Id,
    Guid EventId,
    Guid UserId,
    string DisplayName,
    int EventRating,
    int OrganizerRating,
    string? Comment,
    EventReviewVisibility Visibility,
    EventReviewModerationStatus ModerationStatus,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);
