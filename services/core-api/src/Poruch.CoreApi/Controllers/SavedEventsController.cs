using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1")]
[Authorize]
public sealed class SavedEventsController(AppDbContext db) : ControllerBase
{
    [HttpPut("events/{eventId:guid}/saved")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Save(Guid eventId, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        var eventRecord = await db.Events.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == eventId && item.Status == EventStatus.Published, cancellationToken);
        if (eventRecord is null || !await CanView(eventRecord, userId.Value, cancellationToken)) return NotFound();

        db.SavedEvents.Add(new SavedEvent { UserId = userId.Value, EventId = eventId });
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (
            exception.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return NoContent();
        }

        return NoContent();
    }

    [HttpDelete("events/{eventId:guid}/saved")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Remove(Guid eventId, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        await db.SavedEvents
            .Where(item => item.UserId == userId.Value && item.EventId == eventId)
            .ExecuteDeleteAsync(cancellationToken);
        return NoContent();
    }

    private Guid? CurrentUserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private async Task<bool> CanView(EventRecord item, Guid userId, CancellationToken cancellationToken)
    {
        if (item.Visibility == EventVisibility.Public || item.OrganizerId == userId ||
            User.IsInRole("admin") || User.IsInRole("moderator"))
            return true;

        return await db.ParticipationRequests.AsNoTracking().AnyAsync(request =>
            request.EventId == item.Id && request.UserId == userId &&
            request.Status == ParticipationStatus.Approved,
            cancellationToken);
    }
}
