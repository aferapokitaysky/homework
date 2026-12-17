using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Recommendations;
using Poruch.CoreApi.Services;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/events")]
public sealed class EventsController(AppDbContext db, EventSemanticSearch semanticSearch,
    IAvatarObjectStore images, AvatarImageProcessor imageProcessor, ILogger<EventsController> logger) : ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    [EnableRateLimiting("event-search")]
    public async Task<ActionResult<PageResponse<EventResponse>>> List(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? category = null,
        [FromQuery] string? q = null,
        [FromQuery] string? scope = null,
        [FromQuery] bool freeOnly = false,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? to = null,
        [FromQuery] double? minLatitude = null,
        [FromQuery] double? maxLatitude = null,
        [FromQuery] double? minLongitude = null,
        [FromQuery] double? maxLongitude = null,
        [FromQuery] bool semantic = false,
        [FromQuery] string? sort = null,
        CancellationToken cancellationToken = default)
    {
        var newestFirst = string.Equals(sort, "latest", StringComparison.OrdinalIgnoreCase);
        var validSort = string.IsNullOrEmpty(sort) || newestFirst || string.Equals(sort, "earliest", StringComparison.OrdinalIgnoreCase);
        var mineOnly = string.Equals(scope, "mine", StringComparison.OrdinalIgnoreCase);
        var savedOnly = string.Equals(scope, "saved", StringComparison.OrdinalIgnoreCase);
        if (!validSort || (semantic && newestFirst) || page < 1 || page > int.MaxValue / Math.Max(1, pageSize) || pageSize is < 1 or > 50 || (from.HasValue && to.HasValue && from > to) ||
            (!string.IsNullOrWhiteSpace(scope) && !mineOnly && !savedOnly) || q is { Length: > 120 } ||
            (semantic && (string.IsNullOrWhiteSpace(q) || q.Trim().Length < 3)) ||
            !ValidBounds(minLatitude, maxLatitude, min: -90, max: 90) ||
            !ValidBounds(minLongitude, maxLongitude, min: -180, max: 180))
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event filters" });
        }

        var userId = CurrentUserId();
        if ((mineOnly || savedOnly) && userId is null) return Unauthorized();

        var query = db.Events.AsNoTracking();
        query = mineOnly
            ? query.Where(item => item.Status == EventStatus.Published || item.OrganizerId == userId)
            : query.Where(item => item.Status == EventStatus.Published);
        var canViewAllPrivate = User.IsInRole("admin") || User.IsInRole("moderator");
        if (userId is null)
        {
            query = query.Where(item => item.Visibility == EventVisibility.Public);
        }
        else
        {
            var approvedEventIds = db.ParticipationRequests.AsNoTracking()
                .Where(request => request.UserId == userId && request.Status == ParticipationStatus.Approved)
                .Select(request => request.EventId);
            var invitedEventIds = db.EventInvitations.AsNoTracking()
                .Join(db.Events.AsNoTracking(), invitation => invitation.EventId, eventRecord => eventRecord.Id,
                    (invitation, eventRecord) => new { Invitation = invitation, Event = eventRecord })
                .Where(item => item.Invitation.InviteeId == userId &&
                    item.Invitation.Status == EventInvitationStatus.Pending &&
                    db.Friendships.Any(friendship => friendship.Status == FriendshipStatus.Accepted &&
                        ((friendship.UserIdA == item.Event.OrganizerId && friendship.UserIdB == userId) ||
                         (friendship.UserIdB == item.Event.OrganizerId && friendship.UserIdA == userId))))
                .Select(item => item.Invitation.EventId);
            query = query.Where(item => item.Visibility == EventVisibility.Public || canViewAllPrivate ||
                item.OrganizerId == userId || approvedEventIds.Contains(item.Id) || invitedEventIds.Contains(item.Id));
        }

        if (mineOnly)
        {
            var appliedEventIds = db.ParticipationRequests.AsNoTracking()
                .Where(request => request.UserId == userId &&
                    (request.Status == ParticipationStatus.Pending || request.Status == ParticipationStatus.Approved))
                .Select(request => request.EventId);
            query = query.Where(item => item.OrganizerId == userId || appliedEventIds.Contains(item.Id));
        }

        if (savedOnly)
        {
            var savedEventIds = db.SavedEvents.AsNoTracking()
                .Where(saved => saved.UserId == userId)
                .Select(saved => saved.EventId);
            query = query.Where(item => savedEventIds.Contains(item.Id));
        }

        if (!string.IsNullOrWhiteSpace(category))
            query = query.Where(item => item.Category == category.Trim());

        if (!semantic && !string.IsNullOrWhiteSpace(q))
        {
            var pattern = EventSearchPattern.Contains(q);
            query = query.Where(item => EF.Functions.ILike(item.Title, pattern, "\\") ||
                EF.Functions.ILike(item.Description, pattern, "\\") || EF.Functions.ILike(item.Category, pattern, "\\"));
        }

        if (from is not null) query = query.Where(item => item.StartsAt >= from);
        if (to is not null) query = query.Where(item => item.StartsAt <= to);
        if (minLatitude is not null) query = query.Where(item => item.PublicLatitude >= minLatitude);
        if (maxLatitude is not null) query = query.Where(item => item.PublicLatitude <= maxLatitude);
        if (minLongitude is not null) query = query.Where(item => item.PublicLongitude >= minLongitude);
        if (maxLongitude is not null) query = query.Where(item => item.PublicLongitude <= maxLongitude);

        // В текущей схеме нет платных событий, поэтому все события соответствуют фильтру freeOnly.

        int total;
        IReadOnlyList<EventRecord> events;
        if (semantic)
        {
            var result = await semanticSearch.SearchAsync(query, q!, page, pageSize, cancellationToken);
            total = result.Total;
            events = result.Events;
        }
        else
        {
            total = await query.CountAsync(cancellationToken);
            var ordered = newestFirst
                ? query.OrderByDescending(item => item.StartsAt).ThenBy(item => item.Id)
                : query.OrderBy(item => item.StartsAt).ThenBy(item => item.Id);
            events = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(cancellationToken);
        }
        var eventIds = events.Select(item => item.Id).ToArray();
        var attendeeCounts = await db.ParticipationRequests.AsNoTracking()
            .Where(request => eventIds.Contains(request.EventId) && request.Status == ParticipationStatus.Approved)
            .GroupBy(request => request.EventId)
            .Select(group => new { EventId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(group => group.EventId, group => group.Count);
        var viewerStatuses = userId is null
            ? new Dictionary<Guid, string>()
            : await db.ParticipationRequests.AsNoTracking()
                .Where(request => eventIds.Contains(request.EventId) && request.UserId == userId &&
                    (request.Status == ParticipationStatus.Pending || request.Status == ParticipationStatus.Approved ||
                     request.Status == ParticipationStatus.Rejected))
                .ToDictionaryAsync(request => request.EventId, request => request.Status.ToString());
        var savedEventIdsForViewer = userId is null
            ? new HashSet<Guid>()
            : await db.SavedEvents.AsNoTracking()
                .Where(saved => saved.UserId == userId && eventIds.Contains(saved.EventId))
                .Select(saved => saved.EventId)
                .ToHashSetAsync();
        var items = events.Select(item => ToResponse(
            item,
            attendeeCounts.GetValueOrDefault(item.Id),
            viewerStatuses.GetValueOrDefault(item.Id),
            savedEventIdsForViewer.Contains(item.Id))).ToArray();

        return Ok(new PageResponse<EventResponse>(items, page, pageSize, total));
    }

    [HttpPost]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("event-creation")]
    public async Task<ActionResult<EventResponse>> Create(CreateEventRequest request)
    {
        var item = new EventRecord
        {
            OrganizerId = CurrentUserId()!.Value,
            Title = request.Title.Trim(),
            Description = request.Description.Trim(),
            Category = request.Category.Trim(),
            Venue = string.IsNullOrWhiteSpace(request.Venue) ? null : request.Venue.Trim(),
            StartsAt = request.StartsAt.ToUniversalTime(),
            EndsAt = request.EndsAt.ToUniversalTime(),
            Visibility = request.Visibility,
            Capacity = request.Capacity,
            PublicLatitude = Math.Round(request.Latitude, 2),
            PublicLongitude = Math.Round(request.Longitude, 2)
        };

        if (!item.IsValid(DateTimeOffset.UtcNow))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event data" });

        db.Events.Add(item);
        db.OutboxEvents.Add(CreateIndexOutboxEvent(item, "event.created", item.CreatedAt));
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { eventId = item.Id }, await ToResponse(item));
    }

    [HttpGet("{eventId:guid}")]
    [AllowAnonymous]
    public async Task<IActionResult> Get(Guid eventId)
    {
        var item = await db.Events.AsNoTracking().SingleOrDefaultAsync(eventRecord => eventRecord.Id == eventId);
        if (item is null) return NotFound();
        if (item.Visibility == EventVisibility.Private && !await CanViewPrivate(item)) return NotFound();
        var response = await ToResponse(item);
        if (item.Visibility == EventVisibility.Public && item.Status == EventStatus.Published)
        {
            var organizerDisplayName = await db.Users.AsNoTracking()
                .Where(user => user.Id == item.OrganizerId)
                .Select(user => user.DisplayName)
                .SingleAsync();
            var organizerRatings = db.EventReviews.AsNoTracking()
                .Where(review => review.Visibility == EventReviewVisibility.Public &&
                    review.ModerationStatus == EventReviewModerationStatus.Approved &&
                    db.Events.Any(reviewEvent => reviewEvent.Id == review.EventId &&
                        reviewEvent.OrganizerId == item.OrganizerId));
            var organizerAggregate = await organizerRatings.GroupBy(_ => 1)
                .Select(group => new
                {
                    Count = group.Count(),
                    Average = group.Average(review => (double)review.OrganizerRating)
                })
                .SingleOrDefaultAsync();
            return Ok(new PublicEventDetailResponse(
                response.Id,
                response.OrganizerId,
                response.Title,
                response.Description,
                response.Category,
                response.StartsAt,
                response.EndsAt,
                response.Visibility,
                response.Status,
                response.Capacity,
                response.Latitude,
                response.Longitude,
                response.CreatedAt,
                response.AttendeesCount,
                response.ParticipationStatus,
                response.Venue,
                response.IsSaved,
                organizerDisplayName,
                organizerAggregate?.Average,
                organizerAggregate?.Count ?? 0));
        }

        return Ok(response);
    }

    [HttpGet("{eventId:guid}/cover")]
    [AllowAnonymous]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("avatar-read")]
    public async Task<IActionResult> Cover(Guid eventId, CancellationToken cancellationToken)
    {
        var item = await db.Events.AsNoTracking().SingleOrDefaultAsync(e => e.Id == eventId, cancellationToken);
        if (item?.CoverObjectKey is null) return NotFound();
        if (item.Visibility == EventVisibility.Private && !await CanViewPrivate(item)) return NotFound();
        var content = await images.GetAsync(item.CoverObjectKey, cancellationToken);
        return content is null ? NotFound() : File(content, "image/webp");
    }

    [HttpGet("{eventId:guid}/photos")]
    [AllowAnonymous]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Photos(Guid eventId, CancellationToken cancellationToken)
    {
        var item = await db.Events.AsNoTracking().SingleOrDefaultAsync(e => e.Id == eventId, cancellationToken);
        if (item is null || (item.Visibility == EventVisibility.Private && !await CanViewPrivate(item))) return NotFound();
        return Ok(item.GalleryPhotoIds.Select(id => PhotoUrl(eventId, id)));
    }

    [HttpGet("{eventId:guid}/photos/{photoId:guid}")]
    [AllowAnonymous]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [EnableRateLimiting("avatar-read")]
    public async Task<IActionResult> Photo(Guid eventId, Guid photoId, CancellationToken cancellationToken)
    {
        var item = await db.Events.AsNoTracking().SingleOrDefaultAsync(e => e.Id == eventId, cancellationToken);
        if (item is null || !item.GalleryPhotoIds.Contains(photoId) ||
            (item.Visibility == EventVisibility.Private && !await CanViewPrivate(item))) return NotFound();
        var content = await images.GetAsync(PhotoKey(eventId, photoId), cancellationToken);
        return content is null ? NotFound() : File(content, "image/webp");
    }

    [HttpPost("{eventId:guid}/photos")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("avatar-write")]
    [RequestSizeLimit(5 * 1024 * 1024 + 64 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = 5 * 1024 * 1024 + 64 * 1024)]
    public async Task<IActionResult> UploadPhoto(Guid eventId, [FromForm] IFormFile? file, CancellationToken cancellationToken)
    {
        var owner = await db.Events.AsNoTracking().SingleOrDefaultAsync(e => e.Id == eventId, cancellationToken);
        if (owner is null) return NotFound();
        if (!await CanManage(owner)) return Forbid();
        if (file is null || file.Length is < 1 or > AvatarImageProcessor.MaxUploadBytes) return BadRequest();
        byte[] content;
        try
        {
            await using var input = file.OpenReadStream();
            content = await imageProcessor.ProcessCoverAsync(input, cancellationToken);
        }
        catch (InvalidAvatarImageException) { return BadRequest(); }

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var item = await db.Events.FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .SingleOrDefaultAsync(cancellationToken);
        if (item is null) return NotFound();
        if (!await CanManage(item)) return Forbid();
        if (item.Status == EventStatus.Cancelled || item.GalleryPhotoIds.Length >= 12) return Conflict();
        var photoId = Guid.NewGuid();
        var key = PhotoKey(eventId, photoId);
        await images.PutAsync(key, content, cancellationToken);
        item.GalleryPhotoIds = [.. item.GalleryPhotoIds, photoId];
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            await DeleteCoverObject(key);
            throw;
        }
        return Ok(item.GalleryPhotoIds.Select(id => PhotoUrl(eventId, id)));
    }

    [HttpDelete("{eventId:guid}/photos/{photoId:guid}")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("avatar-write")]
    public async Task<IActionResult> DeletePhoto(Guid eventId, Guid photoId, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var item = await db.Events.FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .SingleOrDefaultAsync(cancellationToken);
        if (item is null) return NotFound();
        if (!await CanManage(item)) return Forbid();
        if (item.Status == EventStatus.Cancelled) return Conflict();
        if (!item.GalleryPhotoIds.Contains(photoId)) return NotFound();
        item.GalleryPhotoIds = item.GalleryPhotoIds.Where(id => id != photoId).ToArray();
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        await DeleteCoverObject(PhotoKey(eventId, photoId));
        return Ok(item.GalleryPhotoIds.Select(id => PhotoUrl(eventId, id)));
    }

    private static string PhotoKey(Guid eventId, Guid photoId) => $"event-photos/{eventId:D}/{photoId:N}.webp";
    private static string PhotoUrl(Guid eventId, Guid photoId) => $"/api/v1/events/{eventId:D}/photos/{photoId:D}";

    [HttpPost("{eventId:guid}/cover")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("avatar-write")]
    [RequestSizeLimit(5 * 1024 * 1024 + 64 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = 5 * 1024 * 1024 + 64 * 1024)]
    public async Task<IActionResult> UploadCover(Guid eventId, [FromForm] IFormFile? file, CancellationToken cancellationToken)
    {
        var owner = await db.Events.AsNoTracking().SingleOrDefaultAsync(e => e.Id == eventId, cancellationToken);
        if (owner is null) return NotFound();
        if (!await CanManage(owner)) return Forbid();
        if (file is null || file.Length is < 1 or > AvatarImageProcessor.MaxUploadBytes) return BadRequest();
        byte[] content;
        try
        {
            await using var input = file.OpenReadStream();
            content = await imageProcessor.ProcessCoverAsync(input, cancellationToken);
        }
        catch (InvalidAvatarImageException)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid cover image" });
        }
        return await ChangeCover(eventId, content, cancellationToken);
    }

    [HttpDelete("{eventId:guid}/cover")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("avatar-write")]
    public Task<IActionResult> DeleteCover(Guid eventId, CancellationToken cancellationToken) =>
        ChangeCover(eventId, null, cancellationToken);

    private async Task<IActionResult> ChangeCover(Guid eventId, byte[]? content, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var item = await db.Events.FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .SingleOrDefaultAsync(cancellationToken);
        if (item is null) return NotFound();
        if (!await CanManage(item)) return Forbid();
        if (item.Status == EventStatus.Cancelled) return Conflict();
        var oldKey = item.CoverObjectKey;
        var newKey = content is null ? null : $"event-covers/{eventId:D}/{Guid.NewGuid():N}.webp";
        if (newKey is not null && content is not null) await images.PutAsync(newKey, content, cancellationToken);
        item.CoverObjectKey = newKey;
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            if (newKey is not null) await DeleteCoverObject(newKey);
            throw;
        }
        if (oldKey is not null) await DeleteCoverObject(oldKey);
        return Ok(new { coverUrl = newKey is null ? null : $"/api/v1/events/{eventId:D}/cover" });
    }

    private async Task DeleteCoverObject(string key)
    {
        try { await images.DeleteAsync(key, CancellationToken.None); }
        catch (Exception exception) { logger.LogWarning(exception, "Could not remove an obsolete event cover"); }
    }

    [HttpPatch("{eventId:guid}")]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventResponse>> Update(
        Guid eventId,
        UpdateEventRequest request,
        CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var lockedEvents = await db.Events
            .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .ToListAsync(cancellationToken);
        if (lockedEvents.Count == 0) return NotFound();
        var item = lockedEvents[0];
        if (!await CanManage(item)) return Forbid();
        if (item.Status == EventStatus.Cancelled)
            return Conflict(new ProblemDetails { Status = 409, Title = "Cancelled events cannot be edited" });

        var now = DateTimeOffset.UtcNow;
        if (item.EndsAt <= now)
            return Conflict(new ProblemDetails { Status = 409, Title = "Completed events cannot be edited" });
        var originalStart = item.StartsAt;

        item.Title = request.Title?.Trim() ?? item.Title;
        item.Description = request.Description?.Trim() ?? item.Description;
        item.Category = request.Category?.Trim() ?? item.Category;
        if (request.Venue is not null)
        {
            var venue = request.Venue.Trim();
            item.Venue = venue.Length == 0 ? null : venue;
        }
        item.StartsAt = request.StartsAt?.ToUniversalTime() ?? item.StartsAt;
        item.EndsAt = request.EndsAt?.ToUniversalTime() ?? item.EndsAt;
        item.Visibility = request.Visibility ?? item.Visibility;
        item.Capacity = request.Capacity ?? item.Capacity;
        item.PublicLatitude = request.Latitude is null ? item.PublicLatitude : Math.Round(request.Latitude.Value, 2);
        item.PublicLongitude = request.Longitude is null ? item.PublicLongitude : Math.Round(request.Longitude.Value, 2);

        if (item.EndsAt <= now || !item.IsValid(now, allowStarted: originalStart <= now && item.StartsAt == originalStart))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event data" });

        if (request.Capacity is not null)
        {
            var approvedCount = await db.ParticipationRequests.CountAsync(
                participation => participation.EventId == item.Id &&
                    participation.Status == ParticipationStatus.Approved,
                cancellationToken);
            if (item.Capacity < approvedCount)
                return Conflict(new ProblemDetails
                {
                    Status = StatusCodes.Status409Conflict,
                    Title = "Capacity cannot be lower than the number of approved participants"
                });
        }

        var updatedAt = DateTimeOffset.UtcNow;
        db.OutboxEvents.Add(CreateIndexOutboxEvent(item, "event.updated", updatedAt));
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(await ToResponse(item));
    }

    [HttpDelete("{eventId:guid}")]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Cancel(Guid eventId)
    {
        await using var transaction = await db.Database.BeginTransactionAsync();
        var item = await db.Events
            .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .SingleOrDefaultAsync();
        if (item is null) return NotFound();
        if (!await CanManage(item)) return Forbid();

        if (item.Status != EventStatus.Cancelled)
        {
            var now = DateTimeOffset.UtcNow;
            item.Status = EventStatus.Cancelled;
            db.OutboxEvents.Add(new OutboxEvent
            {
                Id = Guid.NewGuid(),
                EventType = "event.cancelled",
                AggregateId = item.Id,
                CreatedAt = now,
                NextAttemptAt = now
            });
        }

        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return NoContent();
    }

    private Guid? CurrentUserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private async Task<bool> CanViewPrivate(EventRecord item)
    {
        var userId = CurrentUserId();
        if (userId is null) return false;
        if (item.OrganizerId == userId || User.IsInRole("admin") || User.IsInRole("moderator")) return true;
        if (await db.ParticipationRequests.AnyAsync(request => request.EventId == item.Id &&
            request.UserId == userId &&
            request.Status == ParticipationStatus.Approved)) return true;

        return await db.EventInvitations.AnyAsync(invitation => invitation.EventId == item.Id &&
            invitation.InviteeId == userId && invitation.Status == EventInvitationStatus.Pending &&
            db.Friendships.Any(friendship => friendship.Status == FriendshipStatus.Accepted &&
                ((friendship.UserIdA == item.OrganizerId && friendship.UserIdB == userId) ||
                 (friendship.UserIdB == item.OrganizerId && friendship.UserIdA == userId))));
    }

    private Task<bool> CanManage(EventRecord item) => Task.FromResult(
        item.OrganizerId == CurrentUserId() || User.IsInRole("admin"));

    private static OutboxEvent CreateIndexOutboxEvent(
        EventRecord item,
        string eventType,
        DateTimeOffset occurredAt)
    {
        object eventDocument = item.Visibility == EventVisibility.Public
            ? new
            {
                visibility = item.Visibility.ToString(),
                title = item.Title,
                description = item.Description,
                category = item.Category,
                startsAt = item.StartsAt
            }
            : new { visibility = item.Visibility.ToString() };

        return new OutboxEvent
        {
            Id = Guid.NewGuid(),
            EventType = eventType,
            AggregateId = item.Id,
            CreatedAt = occurredAt,
            NextAttemptAt = occurredAt,
            Payload = JsonSerializer.Serialize(new { @event = eventDocument }, JsonSerializerOptions.Web)
        };
    }

    private static bool ValidBounds(double? lower, double? upper, double min, double max) =>
        (!lower.HasValue || lower >= min) && (!upper.HasValue || upper <= max) &&
        (!lower.HasValue || !upper.HasValue || lower <= upper);

    private async Task<EventResponse> ToResponse(EventRecord item)
    {
        var attendeesCount = await db.ParticipationRequests.AsNoTracking()
            .CountAsync(request => request.EventId == item.Id && request.Status == ParticipationStatus.Approved);
        var userId = CurrentUserId();
        var status = userId is null
            ? null
            : await db.ParticipationRequests.AsNoTracking()
                .Where(request => request.EventId == item.Id && request.UserId == userId &&
                    (request.Status == ParticipationStatus.Pending || request.Status == ParticipationStatus.Approved ||
                     request.Status == ParticipationStatus.Rejected))
                .Select(request => (ParticipationStatus?)request.Status)
                .SingleOrDefaultAsync();

        var isSaved = userId is not null && await db.SavedEvents.AsNoTracking()
            .AnyAsync(saved => saved.EventId == item.Id && saved.UserId == userId);

        return ToResponse(item, attendeesCount, status?.ToString(), isSaved);
    }

    private EventResponse ToResponse(
        EventRecord item,
        int attendeesCount,
        string? participationStatus,
        bool isSaved = false) => new(
        item.Id, item.OrganizerId, item.Title, item.Description, item.Category, item.StartsAt,
        item.EndsAt, item.Visibility, item.Status, item.Capacity, item.PublicLatitude,
        item.PublicLongitude, item.CreatedAt, attendeesCount, participationStatus,
        CanViewPrivateVenue(item, participationStatus) ? item.Venue : null,
        isSaved, item.CoverObjectKey is null ? null : $"/api/v1/events/{item.Id:D}/cover");

    private bool CanViewPrivateVenue(EventRecord item, string? participationStatus) =>
        item.Visibility != EventVisibility.Private ||
        item.OrganizerId == CurrentUserId() ||
        User.IsInRole("admin") ||
        User.IsInRole("moderator") ||
        participationStatus == ParticipationStatus.Approved.ToString();
}
