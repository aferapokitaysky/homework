using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Recommendations;

public sealed record SemanticEventSearchResult(IReadOnlyList<EventRecord> Events, int Total);

public sealed class EventSemanticSearch(AiSemanticSearchClient aiSearchClient)
{
    private const int CandidateLimit = 500;
    // Косинусная близость сама по себе не гарантирует релевантность результата.
    private const double MinimumSimilarity = 0.65;

    public async Task<SemanticEventSearchResult> SearchAsync(
        IQueryable<EventRecord> accessibleEvents,
        string searchText,
        int page,
        int pageSize,
        CancellationToken cancellationToken)
    {
        var candidates = await accessibleEvents
            .Where(item => item.Visibility == EventVisibility.Public)
            .OrderBy(item => item.StartsAt)
            .ThenBy(item => item.Id)
            .Take(CandidateLimit)
            .ToListAsync(cancellationToken);
        var candidateIds = candidates.Select(item => item.Id).ToArray();
        var ranked = candidateIds.Length == 0
            ? null
            : await aiSearchClient.SearchAsync(searchText.Trim(), candidateIds, cancellationToken);
        var allowedIds = candidateIds.ToHashSet();
        var rankedIds = ranked?
            .Where(item => allowedIds.Contains(item.EventId) && double.IsFinite(item.Score) &&
                item.Score is >= MinimumSimilarity and <= 1)
            .DistinctBy(item => item.EventId)
            .OrderByDescending(item => item.Score)
            .ThenBy(item => item.EventId)
            .Select(item => item.EventId)
            .ToArray() ?? [];

        if (rankedIds.Length == 0)
        {
            var exactMatches = ApplyTextFilter(accessibleEvents, searchText);
            var total = await exactMatches.CountAsync(cancellationToken);
            var events = await exactMatches.OrderBy(item => item.StartsAt).ThenBy(item => item.Id)
                .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(cancellationToken);
            return new SemanticEventSearchResult(events, total);
        }

        var rankedSet = rankedIds.ToHashSet();
        var lexicalIds = await ApplyTextFilter(accessibleEvents, searchText)
            .OrderBy(item => item.StartsAt)
            .ThenBy(item => item.Id)
            .Select(item => item.Id)
            .ToListAsync(cancellationToken);
        var orderedIds = rankedIds.Concat(lexicalIds.Where(id => !rankedSet.Contains(id))).ToArray();
        var pageIds = orderedIds.Skip((page - 1) * pageSize).Take(pageSize).ToArray();
        if (pageIds.Length == 0) return new SemanticEventSearchResult([], orderedIds.Length);

        var eventsById = await accessibleEvents.Where(item => pageIds.Contains(item.Id))
            .ToDictionaryAsync(item => item.Id, cancellationToken);
        var pageEvents = pageIds.Where(eventsById.ContainsKey).Select(id => eventsById[id]).ToArray();
        return new SemanticEventSearchResult(pageEvents, orderedIds.Length);
    }

    private static IQueryable<EventRecord> ApplyTextFilter(IQueryable<EventRecord> events, string searchText)
    {
        var pattern = EventSearchPattern.Contains(searchText);
        return events.Where(item => EF.Functions.ILike(item.Title, pattern, "\\") ||
            EF.Functions.ILike(item.Description, pattern, "\\") || EF.Functions.ILike(item.Category, pattern, "\\"));
    }
}
