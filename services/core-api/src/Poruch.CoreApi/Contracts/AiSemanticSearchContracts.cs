namespace Poruch.CoreApi.Contracts;

public sealed record AiSemanticSearchRequest(string Query, IReadOnlyList<Guid> CandidateEventIds);

public sealed record AiSemanticSearchResponse(IReadOnlyList<AiRecommendationItem> Matches, string Source);
