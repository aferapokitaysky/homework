using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1")]
public sealed class EventReviewsController(AppDbContext db, TimeProvider timeProvider) : ControllerBase
{
    [HttpPut("events/{eventId:guid}/review")]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventReviewResponse>> Upsert(
        Guid eventId,
        UpsertEventReviewRequest request,
        CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        if (!Enum.IsDefined(request.Visibility))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid review visibility" });

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var eventRows = await db.Events.FromSqlInterpolated($"""
            SELECT * FROM events WHERE "Id" = {eventId} FOR UPDATE
            """).ToListAsync(cancellationToken);
        if (eventRows.Count == 0) return NotFound();

        var eventRecord = eventRows[0];
        var now = timeProvider.GetUtcNow();
        if (eventRecord.Status == EventStatus.Cancelled || eventRecord.EndsAt > now ||
            eventRecord.CompletionRecordedAt is null)
            return Conflict(new ProblemDetails { Status = 409, Title = "Reviews are available after event completion" });
        if (eventRecord.OrganizerId == userId)
            return Forbid();

        var eligible = await db.EventReviewEligibilities.AnyAsync(
            item => item.EventId == eventId && item.UserId == userId,
            cancellationToken);
        if (!eligible) return Forbid();

        var review = await db.EventReviews.SingleOrDefaultAsync(
            item => item.EventId == eventId && item.UserId == userId,
            cancellationToken);
        var normalizedComment = NormalizeComment(request.Comment);
        if (review is null)
        {
            review = new EventReview
            {
                EventId = eventId,
                UserId = userId.Value,
                CreatedAt = now,
                UpdatedAt = now
            };
            db.EventReviews.Add(review);
        }

        var changed = review.EventRating != request.EventRating ||
            review.OrganizerRating != request.OrganizerRating ||
            review.Comment != normalizedComment ||
            review.Visibility != request.Visibility;
        if (changed)
        {
            review.EventRating = request.EventRating;
            review.OrganizerRating = request.OrganizerRating;
            review.Comment = normalizedComment;
            review.Visibility = request.Visibility;
            review.ModerationStatus = EventReviewModerationStatus.Pending;
            review.ModeratorId = null;
            review.ModeratedAt = null;
            review.UpdatedAt = now;
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        var displayName = await db.Users.AsNoTracking()
            .Where(user => user.Id == userId)
            .Select(user => user.DisplayName)
            .SingleAsync(cancellationToken);
        return Ok(ToResponse(review, displayName));
    }

    [HttpGet("events/{eventId:guid}/reviews")]
    [AllowAnonymous]
    public async Task<ActionResult<EventReviewsResponse>> ListPublic(
        Guid eventId,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        if (page < 1 || pageSize is < 1 or > 50 || page > int.MaxValue / pageSize)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });

        var eventRecord = await db.Events.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == eventId, cancellationToken);
        if (eventRecord is null) return NotFound();
        if (eventRecord.Visibility == EventVisibility.Private && !await CanViewPrivate(eventRecord, cancellationToken))
            return NotFound();

        var approvedPublic = db.EventReviews.AsNoTracking()
            .Where(item => item.EventId == eventId && item.Visibility == EventReviewVisibility.Public &&
                item.ModerationStatus == EventReviewModerationStatus.Approved);
        var aggregates = await approvedPublic.GroupBy(_ => 1)
            .Select(group => new
            {
                Count = group.Count(),
                EventAverage = group.Average(item => (double)item.EventRating),
                OrganizerAverage = group.Average(item => (double)item.OrganizerRating)
            })
            .SingleOrDefaultAsync(cancellationToken);

        var query = approvedPublic
            .Join(db.Users.AsNoTracking(), review => review.UserId, user => user.Id,
                (review, user) => new { Review = review, User = user })
            .OrderByDescending(item => item.Review.CreatedAt)
            .ThenByDescending(item => item.Review.Id);
        var total = await query.CountAsync(cancellationToken);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize)
            .Select(item => new PublicEventReviewResponse(
                item.Review.Id,
                item.User.Id,
                item.User.DisplayName,
                item.Review.EventRating,
                item.Review.OrganizerRating,
                item.Review.Comment,
                item.Review.CreatedAt))
            .ToListAsync(cancellationToken);

        return Ok(new EventReviewsResponse(items, page, pageSize, total,
            aggregates?.EventAverage, aggregates?.Count ?? 0,
            aggregates?.OrganizerAverage, aggregates?.Count ?? 0));
    }

    [HttpGet("me/reviews/pending")]
    [Authorize]
    public async Task<ActionResult<IReadOnlyList<PendingEventReviewResponse>>> Pending(
        CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();

        var items = await db.EventReviewEligibilities.AsNoTracking()
            .Where(eligibility => eligibility.UserId == userId &&
                !db.EventReviews.Any(review => review.EventId == eligibility.EventId && review.UserId == userId))
            .Join(db.Events.AsNoTracking(), eligibility => eligibility.EventId, eventRecord => eventRecord.Id,
                (_, eventRecord) => eventRecord)
            .Where(item => item.Status == EventStatus.Published && item.EndsAt <= timeProvider.GetUtcNow())
            .OrderByDescending(item => item.EndsAt)
            .ThenBy(item => item.Id)
            .Select(item => new PendingEventReviewResponse(
                item.Id, item.Title, item.Category, item.StartsAt, item.EndsAt, item.Venue))
            .ToListAsync(cancellationToken);
        return Ok(items);
    }

    [HttpGet("admin/event-reviews")]
    [Authorize(Roles = "admin,moderator")]
    public async Task<ActionResult<PageResponse<EventReviewModerationResponse>>> ListForModeration(
        [FromQuery] EventReviewModerationStatus status = EventReviewModerationStatus.Pending,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        if (!Enum.IsDefined(status) || page < 1 || pageSize is < 1 or > 50 || page > int.MaxValue / pageSize)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid moderation filters" });

        var query = db.EventReviews.AsNoTracking()
            .Where(item => item.Visibility == EventReviewVisibility.Public && item.ModerationStatus == status)
            .Join(db.Users.AsNoTracking(), review => review.UserId, user => user.Id,
                (review, user) => new { Review = review, User = user })
            .OrderBy(item => item.Review.CreatedAt)
            .ThenBy(item => item.Review.Id);
        var total = await query.CountAsync(cancellationToken);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize)
            .Select(item => new EventReviewModerationResponse(
                item.Review.Id,
                item.Review.EventId,
                item.User.Id,
                item.User.DisplayName,
                item.Review.EventRating,
                item.Review.OrganizerRating,
                item.Review.Comment,
                item.Review.Visibility,
                item.Review.ModerationStatus,
                item.Review.CreatedAt,
                item.Review.UpdatedAt))
            .ToListAsync(cancellationToken);
        return Ok(new PageResponse<EventReviewModerationResponse>(items, page, pageSize, total));
    }

    [HttpPatch("admin/event-reviews/{reviewId:guid}")]
    [Authorize(Roles = "admin,moderator")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventReviewModerationResponse>> Moderate(
        Guid reviewId,
        ModerateEventReviewRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Status is not (EventReviewModerationStatus.Approved or EventReviewModerationStatus.Rejected))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Status must be Approved or Rejected" });

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var reviewRows = await db.EventReviews.FromSqlInterpolated($"""
            SELECT * FROM event_reviews WHERE "Id" = {reviewId} FOR UPDATE
            """).ToListAsync(cancellationToken);
        if (reviewRows.Count == 0) return NotFound();
        var review = reviewRows[0];
        if (review.Visibility != EventReviewVisibility.Public)
            return Conflict(new ProblemDetails { Status = 409, Title = "Private reviews cannot be moderated" });
        if (review.ModerationStatus != EventReviewModerationStatus.Pending)
            return Conflict(new ProblemDetails { Status = 409, Title = "Review has already been moderated" });

        review.ModerationStatus = request.Status;
        review.ModeratorId = CurrentUserId();
        review.ModeratedAt = review.UpdatedAt = timeProvider.GetUtcNow();
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        var author = await db.Users.AsNoTracking().Where(user => user.Id == review.UserId)
            .Select(user => user.DisplayName).SingleAsync(cancellationToken);
        return Ok(ToModerationResponse(review, author));
    }

    private async Task<bool> CanViewPrivate(EventRecord item, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return false;
        if (item.OrganizerId == userId || User.IsInRole("admin") || User.IsInRole("moderator")) return true;
        if (await db.ParticipationRequests.AnyAsync(request => request.EventId == item.Id &&
            request.UserId == userId && request.Status == ParticipationStatus.Approved, cancellationToken)) return true;

        return await db.EventInvitations.AnyAsync(invitation => invitation.EventId == item.Id &&
            invitation.InviteeId == userId && invitation.Status == EventInvitationStatus.Pending &&
            db.Friendships.Any(friendship => friendship.Status == FriendshipStatus.Accepted &&
                ((friendship.UserIdA == item.OrganizerId && friendship.UserIdB == userId) ||
                 (friendship.UserIdB == item.OrganizerId && friendship.UserIdA == userId))), cancellationToken);
    }

    private Guid? CurrentUserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static string? NormalizeComment(string? comment)
    {
        if (comment is null) return null;
        var trimmed = comment.Trim();
        return trimmed.Length == 0 ? null : trimmed;
    }

    private static EventReviewResponse ToResponse(EventReview review, string displayName) => new(
        review.Id, review.EventId, review.UserId, displayName, review.EventRating, review.OrganizerRating,
        review.Comment, review.Visibility, review.ModerationStatus, review.CreatedAt, review.UpdatedAt);

    private static EventReviewModerationResponse ToModerationResponse(EventReview review, string displayName) => new(
        review.Id, review.EventId, review.UserId, displayName, review.EventRating, review.OrganizerRating,
        review.Comment, review.Visibility, review.ModerationStatus, review.CreatedAt, review.UpdatedAt);
}
