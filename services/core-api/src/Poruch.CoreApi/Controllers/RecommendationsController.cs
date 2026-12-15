using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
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

        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();

        var user = await db.Users.AsNoTracking()
            .Where(item => item.Id == userId.Value)
            .Select(item => new { item.Interests })
            .SingleOrDefaultAsync(cancellationToken);
        if (user is null) return Unauthorized();

        var approvedEventIds = db.ParticipationRequests.AsNoTracking()
            .Where(request => request.UserId == userId && request.Status == ParticipationStatus.Approved)
            .Select(request => request.EventId);
        var candidates = await db.Events.AsNoTracking()
            .Where(item => item.Status == EventStatus.Published && item.StartsAt > DateTimeOffset.UtcNow &&
                item.OrganizerId != userId &&
                (item.Visibility == EventVisibility.Public || approvedEventIds.Contains(item.Id)) &&
                !db.RecommendationFeedbacks.Any(feedback => feedback.UserId == userId &&
                    feedback.EventId == item.Id && feedback.Feedback == RecommendationFeedbackKind.NotInterested))
            .OrderBy(item => item.StartsAt)
            .Take(50)
            .ToListAsync(cancellationToken);

        var eventIds = candidates.Select(item => item.Id).ToArray();
        var feedbackByEvent = await db.RecommendationFeedbacks.AsNoTracking()
            .Where(item => item.UserId == userId && eventIds.Contains(item.EventId))
            .ToDictionaryAsync(item => item.EventId, item => item.Feedback, cancellationToken);
        var interests = user.Interests
            .Where(interest => !string.IsNullOrWhiteSpace(interest))
            .Select(interest => interest.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(20)
            .ToArray();
        var publicCandidates = candidates.Where(item => item.Visibility == EventVisibility.Public).ToArray();
        var candidateData = publicCandidates.Select(item => new AiEventCandidate(
            item.Id,
            item.Title,
            item.Description.Length > 400 ? item.Description[..400] : item.Description,
            item.Category,
            item.StartsAt,
            latitude.HasValue ? RoundedDistanceKm(latitude.Value, longitude!.Value, item.PublicLatitude, item.PublicLongitude) : null))
            .ToArray();
        var ranked = candidateData.Length == 0
            ? null
            : await aiClient.RankAsync(interests, candidateData, cancellationToken);
        var modelOrder = ranked is null
            ? new Dictionary<Guid, int>()
            : ranked
                .Where(item => double.IsFinite(item.Score) && item.Score is >= 0 and <= 1)
                .DistinctBy(item => item.EventId)
                .OrderByDescending(item => item.Score)
                .Select((item, index) => (item.EventId, index))
                .ToDictionary(item => item.EventId, item => item.index);

        var interestSet = interests.ToHashSet(StringComparer.OrdinalIgnoreCase);
        var now = DateTimeOffset.UtcNow;
        var results = candidates
            .OrderByDescending(item => feedbackByEvent.GetValueOrDefault(item.Id) == RecommendationFeedbackKind.Interested)
            .ThenByDescending(item => interestSet.Contains(item.Category))
            .ThenBy(item => modelOrder.GetValueOrDefault(item.Id, int.MaxValue))
            .ThenBy(item => latitude.HasValue
                ? DistanceKm(latitude.Value, longitude!.Value, item.PublicLatitude, item.PublicLongitude)
                : double.MaxValue)
            .ThenBy(item => item.StartsAt)
            .ThenBy(item => item.Id)
            .Take(20)
            .Select(item => new RecommendationResult(
                ToResponse(item),
                feedbackByEvent.TryGetValue(item.Id, out var feedback) ? feedback.ToString() : null,
                BuildReasons(item, interestSet, now,
                    latitude.HasValue ? RoundedDistanceKm(latitude.Value, longitude!.Value, item.PublicLatitude, item.PublicLongitude) : null)))
            .ToArray();

        return Ok(results);
    }

    [HttpPut("{eventId:guid}/feedback")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> SetFeedback(
        Guid eventId,
        RecommendationFeedbackRequest request,
        CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();

        if (!Enum.TryParse<RecommendationFeedbackKind>(request.Feedback, ignoreCase: false, out var feedback) ||
            !Enum.IsDefined(feedback))
        {
            ModelState.AddModelError(nameof(request.Feedback), "Допустимые значения: Interested или NotInterested.");
            return ValidationProblem(ModelState);
        }

        var eventRecord = await db.Events.AsNoTracking()
            .Where(item => item.Id == eventId && item.Status == EventStatus.Published &&
                item.StartsAt > DateTimeOffset.UtcNow && item.OrganizerId != userId)
            .Select(item => new { item.Id, item.Visibility })
            .SingleOrDefaultAsync(cancellationToken);
        if (eventRecord is null ||
            (eventRecord.Visibility == EventVisibility.Private &&
             !await db.ParticipationRequests.AsNoTracking().AnyAsync(requestItem =>
                 requestItem.EventId == eventId && requestItem.UserId == userId &&
                 requestItem.Status == ParticipationStatus.Approved, cancellationToken)))
        {
            return NotFound();
        }

        var updatedAt = DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO recommendation_feedbacks ("UserId", "EventId", "Feedback", "UpdatedAt")
            VALUES ({userId.Value}, {eventId}, {(int)feedback}, {updatedAt})
            ON CONFLICT ("UserId", "EventId") DO UPDATE
            SET "Feedback" = EXCLUDED."Feedback", "UpdatedAt" = EXCLUDED."UpdatedAt"
            """, cancellationToken);

        return NoContent();
    }

    [HttpDelete("{eventId:guid}/feedback")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> ClearFeedback(Guid eventId, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();

        await db.RecommendationFeedbacks
            .Where(item => item.UserId == userId && item.EventId == eventId)
            .ExecuteDeleteAsync(cancellationToken);
        return NoContent();
    }

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static IReadOnlyList<RecommendationReason> BuildReasons(
        EventRecord item,
        IReadOnlySet<string> interests,
        DateTimeOffset now,
        double? distanceKm)
    {
        var reasons = new List<RecommendationReason>(3);
        if (interests.Contains(item.Category)) reasons.Add(new RecommendationReason("category_match"));
        if (item.StartsAt <= now.AddDays(7)) reasons.Add(new RecommendationReason("starts_within_week"));
        if (distanceKm.HasValue) reasons.Add(new RecommendationReason("distance_km", distanceKm.Value));
        return reasons;
    }

    private static double RoundedDistanceKm(double firstLatitude, double firstLongitude, double secondLatitude, double secondLongitude) =>
        Math.Round(DistanceKm(firstLatitude, firstLongitude, secondLatitude, secondLongitude) * 2,
            MidpointRounding.AwayFromZero) / 2;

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
