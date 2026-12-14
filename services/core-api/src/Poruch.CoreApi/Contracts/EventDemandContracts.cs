using System.ComponentModel.DataAnnotations;

namespace Poruch.CoreApi.Contracts;

public sealed record CreateEventDemandRequest(
    [param: Required, MinLength(3), MaxLength(120)] string Title,
    [param: Required, MinLength(2), MaxLength(60)] string Category,
    [param: Required, MinLength(2), MaxLength(100)] string City);

public sealed record EventDemandResponse(
    Guid Id,
    string Title,
    string Category,
    string City,
    int VoteCount,
    bool HasVoted,
    DateTimeOffset CreatedAt);

public sealed record EventDemandPageResponse(
    IReadOnlyList<EventDemandResponse> Items,
    int Page,
    int PageSize,
    int Total);
