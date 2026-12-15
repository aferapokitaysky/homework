using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/me/reviews")]
[Authorize]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class MyReviewHistoryController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<PageResponse<MyEventReviewResponse>>> List(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        if (page < 1 || pageSize is < 1 or > 50 || page > int.MaxValue / pageSize)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
            return Unauthorized();

        var query = db.EventReviews.AsNoTracking()
            .Where(review => review.UserId == userId)
            .Join(db.Events.AsNoTracking(), review => review.EventId, eventRecord => eventRecord.Id,
                (review, eventRecord) => new { Review = review, Event = eventRecord })
            .OrderByDescending(item => item.Review.CreatedAt)
            .ThenByDescending(item => item.Review.Id);
        var total = await query.CountAsync(cancellationToken);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize)
            .Select(item => new MyEventReviewResponse(
                item.Review.Id,
                item.Review.EventId,
                item.Event.Title,
                item.Event.Category,
                item.Event.StartsAt,
                item.Review.EventRating,
                item.Review.OrganizerRating,
                item.Review.Comment,
                item.Review.Visibility,
                item.Review.ModerationStatus,
                item.Review.CreatedAt,
                item.Review.UpdatedAt))
            .ToListAsync(cancellationToken);

        return Ok(new PageResponse<MyEventReviewResponse>(items, page, pageSize, total));
    }
}
