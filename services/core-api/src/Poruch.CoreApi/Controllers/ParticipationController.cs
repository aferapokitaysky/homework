using System.Data;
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
[Authorize]
public sealed class ParticipationController(AppDbContext db) : ControllerBase
{
    [HttpPost("events/{eventId:guid}/participation-requests")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<ParticipationResponse>> RequestParticipation(Guid eventId)
    {
        var userId = CurrentUserId();
        var eventRecord = await db.Events.SingleOrDefaultAsync(item => item.Id == eventId && item.Status == EventStatus.Published);
        if (eventRecord is null) return NotFound();
        if (eventRecord.OrganizerId == userId) return Conflict(new ProblemDetails { Status = 409, Title = "Organizer is already a member" });

        var existing = await db.ParticipationRequests.SingleOrDefaultAsync(item => item.EventId == eventId && item.UserId == userId);
        if (existing is not null)
        {
            if (existing.Status is ParticipationStatus.Pending or ParticipationStatus.Approved)
                return Conflict(new ProblemDetails { Status = 409, Title = "A participation request already exists" });
            existing.Status = ParticipationStatus.Pending;
            existing.UpdatedAt = DateTimeOffset.UtcNow;
        }
        else
        {
            existing = new ParticipationRequest { EventId = eventId, UserId = userId };
            db.ParticipationRequests.Add(existing);
        }

        await db.SaveChangesAsync();
        return Created($"/api/v1/participation-requests/{existing.Id}", ToResponse(existing));
    }

    [HttpPatch("participation-requests/{requestId:guid}")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<ParticipationResponse>> Moderate(
        Guid requestId,
        ModerateParticipationRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Status is not (ParticipationStatus.Approved or ParticipationStatus.Rejected))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Status must be Approved or Rejected" });

        var eventId = await db.ParticipationRequests.AsNoTracking()
            .Where(item => item.Id == requestId)
            .Select(item => (Guid?)item.EventId)
            .SingleOrDefaultAsync(cancellationToken);
        if (eventId is null) return NotFound();

        var currentEvent = await db.Events.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == eventId.Value, cancellationToken);
        if (currentEvent is null) return NotFound();
        if (currentEvent.OrganizerId != CurrentUserId() && !User.IsInRole("admin")) return Forbid();

        await using var transaction = await db.Database.BeginTransactionAsync(
            IsolationLevel.ReadCommitted,
            cancellationToken);
        var lockedEvents = await db.Events
            .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId.Value} FOR UPDATE")
            .ToListAsync(cancellationToken);
        if (lockedEvents.Count == 0) return NotFound();
        var eventRecord = lockedEvents[0];

        var participation = await db.ParticipationRequests
            .SingleOrDefaultAsync(item => item.Id == requestId && item.EventId == eventRecord.Id, cancellationToken);
        if (participation is null) return NotFound();
        if (eventRecord.OrganizerId != CurrentUserId() && !User.IsInRole("admin")) return Forbid();
        if (request.Status == ParticipationStatus.Approved && eventRecord.Status != EventStatus.Published)
            return Conflict(new ProblemDetails { Status = 409, Title = "Cannot approve participants for an unavailable event" });
        if (participation.Status != ParticipationStatus.Pending)
            return Conflict(new ProblemDetails { Status = 409, Title = "Only pending requests can be moderated" });

        if (request.Status == ParticipationStatus.Approved)
        {
            var approvedCount = await db.ParticipationRequests.CountAsync(item =>
                item.EventId == eventRecord.Id && item.Status == ParticipationStatus.Approved, cancellationToken);
            if (approvedCount >= eventRecord.Capacity)
                return Conflict(new ProblemDetails { Status = 409, Title = "Event capacity has been reached" });
        }

        participation.Status = request.Status;
        participation.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(ToResponse(participation));
    }

    private Guid CurrentUserId() => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static ParticipationResponse ToResponse(ParticipationRequest item) =>
        new(item.Id, item.EventId, item.UserId, item.Status, item.CreatedAt);
}
