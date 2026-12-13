using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Recommendations;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/recommendations")]
[Authorize]
[EnableRateLimiting("recommendations")]
public sealed class RecommendationsController(
    AppDbContext db,
    UserManager<ApplicationUser> users,
    AiRecommendationClient aiClient) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<RecommendationResult>>> Get(
        [FromQuery] double? latitude,
        [FromQuery] double? longitude,
        CancellationToken cancellationToken)
    {
        if (latitude.HasValue != longitude.HasValue ||
            (latitude.HasValue && (latitude is < -90 or > 90 || longitude is < -180 or > 180)))
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = "Latitude and longitude must be provided together within valid ranges" });
        }

        var userId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var user = await users.FindByIdAsync(userId.ToString());
        if (user is null) return Unauthorized();

        var approvedEventIds = db.ParticipationRequests.AsNoTracking()
            .Where(request => request.UserId == userId && request.Status == ParticipationStatus.Approved)
            .Select(request => request.EventId);
        var candidates = await db.Events.AsNoTracking()
            .Where(item => item.Status == EventStatus.Published && item.StartsAt > DateTimeOffset.UtcNow &&
                (item.Visibility == EventVisibility.Public || item.OrganizerId == userId || approvedEventIds.Contains(item.Id)))
            .OrderBy(item => item.StartsAt)
            .Take(50)
            .ToListAsync(cancellationToken);

        var candidateData = candidates.Select(item => new AiEventCandidate(
            item.Id,
            item.Title,
            item.Description.Length > 400 ? item.Description[..400] : item.Description,
            item.Category,
            item.StartsAt,
            latitude.HasValue ? Math.Clamp(Math.Round(DistanceKm(latitude.Value, longitude!.Value, item.PublicLatitude, item.PublicLongitude)), 0, 500) : null))
            .ToArray();
        var candidateMap = candidates.ToDictionary(item => item.Id);

        var interests = user.Interests
            .Where(interest => !string.IsNullOrWhiteSpace(interest))
            .Select(interest => interest.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(20)
            .ToArray();
        var ranked = candidateData.Length == 0
            ? null
            : await aiClient.RankAsync(interests, candidateData, cancellationToken);
        if (ranked is not null)
        {
            var results = ranked
                .Where(item => candidateMap.ContainsKey(item.EventId) && double.IsFinite(item.Score) && item.Score is >= 0 and <= 1)
                .DistinctBy(item => item.EventId)
                .Take(20)
                .Select(item => new RecommendationResult(
                    ToResponse(candidateMap[item.EventId]), item.Score,
                    string.IsNullOrWhiteSpace(item.Reason) ? "Recommended based on your interests" : item.Reason[..Math.Min(item.Reason.Length, 280)]))
                .ToArray();
            if (results.Length > 0) return Ok(results);
        }

        var interestsSet = user.Interests.ToHashSet(StringComparer.OrdinalIgnoreCase);
        var fallback = candidates
            .OrderByDescending(item => interestsSet.Contains(item.Category))
            .ThenBy(item => latitude.HasValue ? DistanceKm(latitude.Value, longitude!.Value, item.PublicLatitude, item.PublicLongitude) : 0)
            .ThenBy(item => item.StartsAt)
            .Take(20)
            .Select(item => new RecommendationResult(ToResponse(item), 0, "Selected from upcoming events and your interests"))
            .ToArray();
        return Ok(fallback);
    }

    private static double DistanceKm(double firstLatitude, double firstLongitude, double secondLatitude, double secondLongitude)
    {
        const double earthRadiusKm = 6371.0;
        var latitudeDelta = DegreesToRadians(secondLatitude - firstLatitude);
        var longitudeDelta = DegreesToRadians(secondLongitude - firstLongitude);
        var value = Math.Pow(Math.Sin(latitudeDelta / 2), 2) +
                    Math.Cos(DegreesToRadians(firstLatitude)) * Math.Cos(DegreesToRadians(secondLatitude)) *
                    Math.Pow(Math.Sin(longitudeDelta / 2), 2);
        return earthRadiusKm * 2 * Math.Asin(Math.Sqrt(value));
    }

    private static double DegreesToRadians(double degrees) => degrees * Math.PI / 180;

    private static EventResponse ToResponse(EventRecord item) => new(
        item.Id, item.OrganizerId, item.Title, item.Description, item.Category, item.StartsAt,
        item.EndsAt, item.Visibility, item.Status, item.Capacity, item.PublicLatitude,
        item.PublicLongitude, item.CreatedAt);
}
