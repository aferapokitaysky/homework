using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/events")]
public sealed class EventsController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<PageResponse<EventResponse>>> List(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? category = null,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? to = null,
        [FromQuery] double? minLatitude = null,
        [FromQuery] double? maxLatitude = null,
        [FromQuery] double? minLongitude = null,
        [FromQuery] double? maxLongitude = null)
    {
        if (page < 1 || pageSize is < 1 or > 50 || (from.HasValue && to.HasValue && from > to) ||
            !ValidBounds(minLatitude, maxLatitude, min: -90, max: 90) ||
            !ValidBounds(minLongitude, maxLongitude, min: -180, max: 180))
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event filters" });
        }

        var query = db.Events.AsNoTracking().Where(item => item.Status == EventStatus.Published);
        var userId = CurrentUserId();
        if (userId is null)
        {
            query = query.Where(item => item.Visibility == EventVisibility.Public);
        }
        else
        {
            var joinedIds = db.ParticipationRequests
                .Where(request => request.UserId == userId && request.Status == ParticipationStatus.Approved)
                .Select(request => request.EventId);
            query = query.Where(item => item.Visibility == EventVisibility.Public || item.OrganizerId == userId || joinedIds.Contains(item.Id));
        }

        if (!string.IsNullOrWhiteSpace(category))
        {
            query = query.Where(item => item.Category == category.Trim());
        }

        if (from is not null) query = query.Where(item => item.StartsAt >= from);
        if (to is not null) query = query.Where(item => item.StartsAt <= to);
        if (minLatitude is not null) query = query.Where(item => item.PublicLatitude >= minLatitude);
        if (maxLatitude is not null) query = query.Where(item => item.PublicLatitude <= maxLatitude);
        if (minLongitude is not null) query = query.Where(item => item.PublicLongitude >= minLongitude);
        if (maxLongitude is not null) query = query.Where(item => item.PublicLongitude <= maxLongitude);

        var total = await query.CountAsync();
        var items = (await query.OrderBy(item => item.StartsAt)
            .Skip((page - 1) * pageSize).Take(pageSize).ToListAsync())
            .Select(ToResponse).ToArray();

        return Ok(new PageResponse<EventResponse>(items, page, pageSize, total));
    }

    [HttpPost]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventResponse>> Create(CreateEventRequest request)
    {
        var item = new EventRecord
        {
            OrganizerId = CurrentUserId()!.Value,
            Title = request.Title.Trim(),
            Description = request.Description.Trim(),
            Category = request.Category.Trim(),
            StartsAt = request.StartsAt.ToUniversalTime(),
            EndsAt = request.EndsAt.ToUniversalTime(),
            Visibility = request.Visibility,
            Capacity = request.Capacity,
            PublicLatitude = Math.Round(request.Latitude, 2),
            PublicLongitude = Math.Round(request.Longitude, 2)
        };

        if (!item.IsValid(DateTimeOffset.UtcNow))
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event data" });
        }

        db.Events.Add(item);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { eventId = item.Id }, ToResponse(item));
    }

    [HttpGet("{eventId:guid}")]
    [AllowAnonymous]
    public async Task<ActionResult<EventResponse>> Get(Guid eventId)
    {
        var item = await db.Events.AsNoTracking().SingleOrDefaultAsync(eventRecord => eventRecord.Id == eventId);
        if (item is null) return NotFound();
        if (item.Visibility == EventVisibility.Private && !await CanViewPrivate(item)) return NotFound();
        return Ok(ToResponse(item));
    }

    [HttpPatch("{eventId:guid}")]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventResponse>> Update(Guid eventId, UpdateEventRequest request)
    {
        var item = await db.Events.SingleOrDefaultAsync(eventRecord => eventRecord.Id == eventId);
        if (item is null) return NotFound();
        if (!await CanManage(item)) return Forbid();

        item.Title = request.Title?.Trim() ?? item.Title;
        item.Description = request.Description?.Trim() ?? item.Description;
        item.Category = request.Category?.Trim() ?? item.Category;
        item.StartsAt = request.StartsAt?.ToUniversalTime() ?? item.StartsAt;
        item.EndsAt = request.EndsAt?.ToUniversalTime() ?? item.EndsAt;
        item.Visibility = request.Visibility ?? item.Visibility;
        item.Capacity = request.Capacity ?? item.Capacity;
        item.PublicLatitude = request.Latitude is null ? item.PublicLatitude : Math.Round(request.Latitude.Value, 2);
        item.PublicLongitude = request.Longitude is null ? item.PublicLongitude : Math.Round(request.Longitude.Value, 2);

        if (!item.IsValid(DateTimeOffset.UtcNow))
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event data" });
        }

        await db.SaveChangesAsync();
        return Ok(ToResponse(item));
    }

    [HttpDelete("{eventId:guid}")]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Cancel(Guid eventId)
    {
        var item = await db.Events.SingleOrDefaultAsync(eventRecord => eventRecord.Id == eventId);
        if (item is null) return NotFound();
        if (!await CanManage(item)) return Forbid();
        item.Status = EventStatus.Cancelled;
        await db.SaveChangesAsync();
        return NoContent();
    }

    private Guid? CurrentUserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private async Task<bool> CanViewPrivate(EventRecord item)
    {
        var userId = CurrentUserId();
        if (userId is null) return false;
        if (item.OrganizerId == userId || User.IsInRole("admin") || User.IsInRole("moderator")) return true;
        return await db.ParticipationRequests.AnyAsync(request => request.EventId == item.Id && request.UserId == userId && request.Status == ParticipationStatus.Approved);
    }

    private Task<bool> CanManage(EventRecord item) => Task.FromResult(
        item.OrganizerId == CurrentUserId() || User.IsInRole("admin"));

    private static bool ValidBounds(double? lower, double? upper, double min, double max) =>
        (!lower.HasValue || lower >= min) && (!upper.HasValue || upper <= max) &&
        (!lower.HasValue || !upper.HasValue || lower <= upper);

    private static EventResponse ToResponse(EventRecord item) => new(
        item.Id, item.OrganizerId, item.Title, item.Description, item.Category, item.StartsAt,
        item.EndsAt, item.Visibility, item.Status, item.Capacity, item.PublicLatitude,
        item.PublicLongitude, item.CreatedAt);
}
