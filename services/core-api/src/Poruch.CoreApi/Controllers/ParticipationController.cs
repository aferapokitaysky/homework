using System.Data;
using System.Security.Claims;
using System.Text.Json;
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
    [HttpGet("events/{eventId:guid}/participation-requests")]
    public async Task<ActionResult<ParticipationRequestPageResponse>> ListForEvent(
        Guid eventId,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] bool pendingOnly = false,
        CancellationToken cancellationToken = default)
    {
        if (page < 1 || pageSize is < 1 or > 50)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });

        var eventOwnerId = await db.Events.AsNoTracking()
            .Where(item => item.Id == eventId)
            .Select(item => (Guid?)item.OrganizerId)
            .SingleOrDefaultAsync(cancellationToken);
        if (eventOwnerId is null) return NotFound();
        if (eventOwnerId != CurrentUserId() && !User.IsInRole("admin")) return NotFound();

        var requests = db.ParticipationRequests.AsNoTracking()
            .Where(item => item.EventId == eventId);
        if (pendingOnly) requests = requests.Where(item => item.Status == ParticipationStatus.Pending);
        var total = await requests.CountAsync(cancellationToken);
        var items = await requests
            .Join(db.Users.AsNoTracking(), request => request.UserId, user => user.Id,
                (request, user) => new { Request = request, User = user })
            .OrderByDescending(item => item.Request.CreatedAt)
            .ThenBy(item => item.Request.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(item => new ParticipationRequestItem(
                item.Request.Id,
                item.Request.UserId,
                item.User.DisplayName,
                item.Request.Status,
                item.Request.CreatedAt))
            .ToListAsync(cancellationToken);

        return Ok(new ParticipationRequestPageResponse(items, total));
    }

    [HttpPost("events/{eventId:guid}/participation-requests")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<ParticipationResponse>> RequestParticipation(
        Guid eventId,
        CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        await using var transaction = await db.Database.BeginTransactionAsync(
            IsolationLevel.ReadCommitted,
            cancellationToken);
        var lockedEvents = await db.Events
            .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .ToListAsync(cancellationToken);
        if (lockedEvents.Count == 0) return NotFound();

        var eventRecord = lockedEvents[0];
        if (eventRecord.EndsAt <= DateTimeOffset.UtcNow)
            return Conflict(new ProblemDetails { Status = 409, Title = "Participation is closed after event end" });
        if (eventRecord.Status != EventStatus.Published) return NotFound();
        if (eventRecord.OrganizerId == userId) return Conflict(new ProblemDetails { Status = 409, Title = "Organizer is already a member" });

        var existing = await db.ParticipationRequests.SingleOrDefaultAsync(
            item => item.EventId == eventId && item.UserId == userId,
            cancellationToken);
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

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Created($"/api/v1/participation-requests/{existing.Id}", ToResponse(existing));
    }

    [HttpDelete("participation-requests/{requestId:guid}")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Withdraw(Guid requestId, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        var eventId = await db.ParticipationRequests.AsNoTracking()
            .Where(item => item.Id == requestId && item.UserId == userId)
            .Select(item => (Guid?)item.EventId)
            .SingleOrDefaultAsync(cancellationToken);
        if (eventId is null) return NotFound();

        await using var transaction = await db.Database.BeginTransactionAsync(
            IsolationLevel.ReadCommitted,
            cancellationToken);
        var lockedEvents = await db.Events
            .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId.Value} FOR UPDATE")
            .ToListAsync(cancellationToken);
        if (lockedEvents.Count == 0) return NotFound();
        if (lockedEvents[0].EndsAt <= DateTimeOffset.UtcNow)
            return Conflict(new ProblemDetails { Status = 409, Title = "Participation is closed after event end" });
        var participation = await db.ParticipationRequests
            .SingleOrDefaultAsync(item => item.Id == requestId && item.UserId == userId, cancellationToken);
        if (participation is null) return NotFound();
        if (participation.Status is not (ParticipationStatus.Pending or ParticipationStatus.Approved))
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Only active participation requests can be withdrawn."
            });

        var wasApproved = participation.Status == ParticipationStatus.Approved;
        participation.Status = ParticipationStatus.Withdrawn;
        participation.UpdatedAt = DateTimeOffset.UtcNow;
        if (wasApproved)
        {
            db.OutboxEvents.Add(new OutboxEvent
            {
                Id = Guid.NewGuid(),
                EventType = "membership.revoked",
                AggregateId = participation.EventId,
                RecipientUserId = participation.UserId,
                CreatedAt = participation.UpdatedAt,
                NextAttemptAt = participation.UpdatedAt
            });
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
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
        if (eventRecord.EndsAt <= DateTimeOffset.UtcNow)
            return Conflict(new ProblemDetails { Status = 409, Title = "Participation is closed after event end" });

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

        var now = DateTimeOffset.UtcNow;
        participation.Status = request.Status;
        participation.UpdatedAt = now;
        db.OutboxEvents.Add(new OutboxEvent
        {
            Id = Guid.NewGuid(),
            EventType = request.Status == ParticipationStatus.Approved
                ? "membership.approved"
                : "membership.rejected",
            AggregateId = participation.Id,
            RecipientUserId = participation.UserId,
            Payload = JsonSerializer.Serialize(new { eventId = participation.EventId }),
            CreatedAt = now,
            NextAttemptAt = now
        });
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(ToResponse(participation));
    }

    private Guid CurrentUserId() => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static ParticipationResponse ToResponse(ParticipationRequest item) =>
        new(item.Id, item.EventId, item.UserId, item.Status, item.CreatedAt);
}
