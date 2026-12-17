using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Contracts;

public sealed record RegisterRequest(
    [param: Required, EmailAddress, MaxLength(256)] string Email,
    [param: Required, MinLength(12), MaxLength(128)] string Password,
    [param: Required, MinLength(2), MaxLength(80)] string DisplayName);

public sealed record LoginRequest(
    [param: Required, EmailAddress, MaxLength(256)] string Email,
    [param: Required, MaxLength(128)] string Password);

public sealed record UserResponse(Guid Id, string Email, string DisplayName, IReadOnlyList<string> Roles);

public sealed record AuthResponse(UserResponse User);

public sealed record CreateEventRequest(
    [param: Required, MinLength(3), MaxLength(120)] string Title,
    [param: MaxLength(5000)] string Description,
    [param: Required, MaxLength(60)] string Category,
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt,
    EventVisibility Visibility,
    [param: Range(1, 10000)] int Capacity,
    [param: Range(-90, 90)] double Latitude,
    [param: Range(-180, 180)] double Longitude,
    [param: MaxLength(120)] string? Venue = null);

public sealed record UpdateEventRequest(
    [param: MinLength(3), MaxLength(120)] string? Title,
    [param: MaxLength(5000)] string? Description,
    [param: MaxLength(60)] string? Category,
    DateTimeOffset? StartsAt,
    DateTimeOffset? EndsAt,
    EventVisibility? Visibility,
    [param: Range(1, 10000)] int? Capacity,
    [param: Range(-90, 90)] double? Latitude,
    [param: Range(-180, 180)] double? Longitude,
    [param: MaxLength(120)] string? Venue = null);

public sealed record EventResponse(
    Guid Id,
    Guid OrganizerId,
    string Title,
    string Description,
    string Category,
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt,
    EventVisibility Visibility,
    EventStatus Status,
    int Capacity,
    double Latitude,
    double Longitude,
    DateTimeOffset CreatedAt,
    int AttendeesCount = 0,
    string? ParticipationStatus = null,
    string? Venue = null,
    bool IsSaved = false,
    string? CoverUrl = null);

public sealed record PublicEventDetailResponse(
    Guid Id,
    Guid OrganizerId,
    string Title,
    string Description,
    string Category,
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt,
    EventVisibility Visibility,
    EventStatus Status,
    int Capacity,
    double Latitude,
    double Longitude,
    DateTimeOffset CreatedAt,
    int AttendeesCount,
    string? ParticipationStatus,
    string? Venue,
    bool IsSaved,
    string OrganizerDisplayName,
    double? OrganizerRatingAverage,
    int OrganizerRatingCount);

public sealed record PageResponse<T>(IReadOnlyList<T> Items, int Page, int PageSize, int Total);

public sealed record ParticipationResponse(Guid Id, Guid EventId, Guid UserId, ParticipationStatus Status, DateTimeOffset CreatedAt);

public sealed record ParticipationRequestItem(
    Guid Id,
    Guid UserId,
    string DisplayName,
    ParticipationStatus Status,
    DateTimeOffset CreatedAt);

public sealed record ParticipationRequestPageResponse(
    IReadOnlyList<ParticipationRequestItem> Items,
    int Total);

public sealed record ModerateParticipationRequest([param: Required] ParticipationStatus Status);

public sealed record CreateReportRequest(
    ReportTargetType TargetType,
    Guid TargetId,
    [param: Required, MinLength(5), MaxLength(1000)] string Reason);

public sealed record ReportResponse(
    Guid Id,
    Guid ReporterId,
    ReportTargetType TargetType,
    Guid TargetId,
    string Reason,
    ReportStatus Status,
    Guid? ModeratorId,
    string? Resolution,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ResolvedAt);

public sealed record ModerateReportRequest(
    ReportStatus Status,
    [param: Required, MinLength(3), MaxLength(1000)] string Resolution);

public sealed record ModerationDecisionAuditResponse(
    Guid Id,
    Guid ReportId,
    Guid ActorId,
    ReportStatus OldStatus,
    ReportStatus NewStatus,
    DateTimeOffset CreatedAt);

public sealed record UpdateProfileRequest(
    [param: MinLength(2), MaxLength(80)] string? DisplayName = null,
    [param: MaxLength(20)] IReadOnlyList<string>? Interests = null,
    bool? ShowInterestsOnProfile = null,
    ProfileContactsUpdate? Contacts = null,
    bool? ShowContactsToFriendsAndParticipants = null,
    bool? ShowEventHistoryOnProfile = null,
    string? Bio = null);

public sealed record ProfileContactsUpdate(JsonElement ContactEmail, JsonElement Phone, JsonElement Telegram);

public sealed record ProfileResponse(
    Guid Id,
    string DisplayName,
    IReadOnlyList<string> Interests,
    bool ShowInterestsOnProfile,
    string? ContactEmail,
    string? Phone,
    string? Telegram,
    bool ShowContactsToFriendsAndParticipants,
    bool ShowEventHistoryOnProfile,
    string? Bio,
    string? AvatarUrl);

public sealed record PublicProfileEventHistoryItem(
    Guid EventId,
    string Slug,
    string Title,
    string Category,
    DateTimeOffset StartsAt,
    string Role,
    string? CoverUrl = null,
    string[]? PhotoUrls = null);

public sealed record PublicProfileResponse(
    Guid Id,
    string DisplayName,
    IReadOnlyList<string>? Interests,
    bool IsFollowing,
    string FriendshipStatus,
    double? OrganizerRatingAverage,
    int OrganizerRatingCount,
    string? ContactEmail,
    string? Phone,
    string? Telegram,
    IReadOnlyList<PublicProfileEventHistoryItem>? EventHistory,
    string? Bio,
    string? AvatarUrl);

public sealed record AiEventCandidate(Guid EventId, string Title, string Description, string Category, DateTimeOffset StartsAt, double? DistanceKm);

public sealed record AiRecommendationRequest(IReadOnlyList<string> Interests, IReadOnlyList<AiEventCandidate> Candidates);

public sealed record AiRecommendationItem(Guid EventId, double Score);

public sealed record AiRecommendationResponse(IReadOnlyList<AiRecommendationItem> RankedEvents, string Source);

public sealed record RecommendationReason(string Code, double? Value = null);

public sealed record RecommendationResult(
    EventResponse Event,
    string? Feedback,
    IReadOnlyList<RecommendationReason> Reasons);

public sealed record RecommendationFeedbackRequest(
    [param: Required, RegularExpression("^(Interested|NotInterested)$")] string Feedback);
