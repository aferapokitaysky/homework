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
public sealed class EventInvitationsController(AppDbContext db) : ControllerBase
{
    [HttpGet("events/{eventId:guid}/invitations/friends")]
    public async Task<ActionResult<InvitableFriendResponse>> ListInvitableFriends(
        Guid eventId,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        CancellationToken cancellationToken = default)
    {
        if (!ValidPage(page, pageSize)) return InvalidPagination();
        var eventRecord = await db.Events.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == eventId, cancellationToken);
        if (eventRecord is null) return NotFound();
        if (!CanManage(eventRecord)) return NotFound();

        var organizerId = eventRecord.OrganizerId;
        var friends = db.Friendships.AsNoTracking()
            .Where(item => item.Status == FriendshipStatus.Accepted &&
                (item.UserIdA == organizerId || item.UserIdB == organizerId))
            .Join(db.Users.AsNoTracking(),
                friendship => friendship.UserIdA == organizerId ? friendship.UserIdB : friendship.UserIdA,
                user => user.Id,
                (_, user) => user)
            .Where(user => !db.EventInvitations.Any(invitation =>
                invitation.EventId == eventId && invitation.InviteeId == user.Id &&
                invitation.Status == EventInvitationStatus.Pending) &&
                !db.ParticipationRequests.Any(participation =>
                    participation.EventId == eventId && participation.UserId == user.Id &&
                    (participation.Status == ParticipationStatus.Pending || participation.Status == ParticipationStatus.Approved)))
            .OrderBy(user => user.DisplayName).ThenBy(user => user.Id)
            .Select(user => new InvitableFriend(user.Id, user.DisplayName));

        var total = await friends.CountAsync(cancellationToken);
        var items = await friends.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(cancellationToken);
        return Ok(new InvitableFriendResponse(items, total));
    }

    [HttpPost("events/{eventId:guid}/invitations")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventInvitationResponse>> Invite(
        Guid eventId,
        InviteFriendRequest request,
        CancellationToken cancellationToken)
    {
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();

        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var lockedEvents = await LockEvent(eventId, cancellationToken);
        if (lockedEvents.Count == 0) return NotFound();
        var eventRecord = lockedEvents[0];
        if (!CanManage(eventRecord)) return NotFound();
        if (!IsAvailable(eventRecord))
            return Conflict(new ProblemDetails { Status = 409, Title = "Invitations are unavailable for this event" });
        if (request.UserId == eventRecord.OrganizerId ||
            !await IsOrganizerFriend(eventRecord.OrganizerId, request.UserId, cancellationToken))
            return BadRequest(new ProblemDetails { Status = 400, Title = "The recipient must be a friend of the event organizer" });

        var participation = await db.ParticipationRequests.SingleOrDefaultAsync(item =>
            item.EventId == eventId && item.UserId == request.UserId, cancellationToken);
        if (participation?.Status is ParticipationStatus.Pending or ParticipationStatus.Approved)
            return Conflict(new ProblemDetails { Status = 409, Title = "The user already has an active participation" });

        var invitation = await db.EventInvitations.SingleOrDefaultAsync(item =>
            item.EventId == eventId && item.InviteeId == request.UserId, cancellationToken);
        if (invitation is not null)
        {
            if (invitation.Status == EventInvitationStatus.Pending)
                return Conflict(new ProblemDetails { Status = 409, Title = "An invitation is already pending" });
            invitation.InviterId = currentUserId.Value;
            invitation.Status = EventInvitationStatus.Pending;
            invitation.CreatedAt = DateTimeOffset.UtcNow;
            invitation.UpdatedAt = invitation.CreatedAt;
        }
        else
        {
            invitation = new EventInvitation
            {
                EventId = eventId,
                InviterId = currentUserId.Value,
                InviteeId = request.UserId
            };
            db.EventInvitations.Add(invitation);
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return StatusCode(StatusCodes.Status201Created, ToResponse(invitation));
    }

    [HttpGet("event-invitations")]
    public async Task<ActionResult<EventInvitationInboxResponse>> ListMine(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        CancellationToken cancellationToken = default)
    {
        if (!ValidPage(page, pageSize)) return InvalidPagination();
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();

        var invitations = db.EventInvitations.AsNoTracking()
            .Where(item => item.InviteeId == currentUserId)
            .Join(db.Events.AsNoTracking(), item => item.EventId, eventRecord => eventRecord.Id,
                (item, eventRecord) => new { Invitation = item, Event = eventRecord })
            .Join(db.Users.AsNoTracking(), item => item.Invitation.InviterId, user => user.Id,
                (item, user) => new { item.Invitation, item.Event, User = user });

        var total = await invitations.CountAsync(cancellationToken);
        var items = await invitations.OrderByDescending(item => item.Invitation.CreatedAt)
            .ThenBy(item => item.Invitation.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(item => new EventInvitationInboxItem(
                    item.Invitation.Id,
                    item.Event.Id,
                    item.Event.Title,
                    item.Event.StartsAt,
                    item.Event.Visibility,
                    item.Invitation.InviterId,
                    item.User.DisplayName,
                    item.Invitation.Status,
                    item.Invitation.CreatedAt))
            .ToListAsync(cancellationToken);
        return Ok(new EventInvitationInboxResponse(items, total));
    }

    [HttpPatch("event-invitations/{invitationId:guid}")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<EventInvitationResponse>> Decide(
        Guid invitationId,
        DecideEventInvitationRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Decision is not (EventInvitationDecision.Accept or EventInvitationDecision.Decline))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Decision must be Accept or Decline" });

        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        var eventId = await db.EventInvitations.AsNoTracking()
            .Where(item => item.Id == invitationId && item.InviteeId == currentUserId)
            .Select(item => (Guid?)item.EventId)
            .SingleOrDefaultAsync(cancellationToken);
        if (eventId is null) return NotFound();

        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var lockedEvents = await LockEvent(eventId.Value, cancellationToken);
        if (lockedEvents.Count == 0) return NotFound();

        var invitationRows = await db.EventInvitations
            .FromSqlInterpolated($"SELECT * FROM event_invitations WHERE \"Id\" = {invitationId} FOR UPDATE")
            .ToListAsync(cancellationToken);
        var invitation = invitationRows.SingleOrDefault(item => item.InviteeId == currentUserId);
        if (invitation is null) return NotFound();
        if (invitation.Status != EventInvitationStatus.Pending)
            return Conflict(new ProblemDetails { Status = 409, Title = "Only pending invitations can be answered" });

        var eventRecord = lockedEvents[0];
        if (request.Decision == EventInvitationDecision.Accept)
        {
            if (!IsAvailable(eventRecord))
                return Conflict(new ProblemDetails { Status = 409, Title = "This event is no longer available" });
            if (!await IsOrganizerFriend(eventRecord.OrganizerId, currentUserId.Value, cancellationToken))
                return Conflict(new ProblemDetails { Status = 409, Title = "The friendship with the event organizer has ended" });

            var participation = await db.ParticipationRequests.SingleOrDefaultAsync(item =>
                item.EventId == eventRecord.Id && item.UserId == currentUserId, cancellationToken);
            if (participation?.Status == ParticipationStatus.Approved)
                return Conflict(new ProblemDetails { Status = 409, Title = "You already participate in this event" });

            var approvedCount = await db.ParticipationRequests.CountAsync(item =>
                item.EventId == eventRecord.Id && item.Status == ParticipationStatus.Approved, cancellationToken);
            if (approvedCount >= eventRecord.Capacity)
                return Conflict(new ProblemDetails { Status = 409, Title = "Event capacity has been reached" });

            if (participation is null)
            {
                participation = new ParticipationRequest { EventId = eventRecord.Id, UserId = currentUserId.Value };
                db.ParticipationRequests.Add(participation);
            }
            participation.Status = ParticipationStatus.Approved;
            participation.UpdatedAt = DateTimeOffset.UtcNow;
            invitation.Status = EventInvitationStatus.Accepted;
        }
        else
        {
            invitation.Status = EventInvitationStatus.Declined;
        }

        invitation.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(ToResponse(invitation));
    }

    private Task<List<EventRecord>> LockEvent(Guid eventId, CancellationToken cancellationToken) => db.Events
        .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
        .ToListAsync(cancellationToken);

    private async Task<bool> IsOrganizerFriend(Guid organizerId, Guid inviteeId, CancellationToken cancellationToken)
    {
        var userIdA = organizerId.CompareTo(inviteeId) < 0 ? organizerId : inviteeId;
        var userIdB = organizerId.CompareTo(inviteeId) < 0 ? inviteeId : organizerId;
        return await db.Friendships.AsNoTracking().AnyAsync(item => item.UserIdA == userIdA &&
            item.UserIdB == userIdB && item.Status == FriendshipStatus.Accepted, cancellationToken);
    }

    private bool CanManage(EventRecord eventRecord) =>
        eventRecord.OrganizerId == CurrentUserId() || User.IsInRole("admin");

    private static bool IsAvailable(EventRecord eventRecord) =>
        eventRecord.Status == EventStatus.Published && eventRecord.StartsAt > DateTimeOffset.UtcNow;

    private Guid? CurrentUserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static bool ValidPage(int page, int pageSize) => page >= 1 && pageSize is >= 1 and <= 50;

    private BadRequestObjectResult InvalidPagination() =>
        BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });

    private static EventInvitationResponse ToResponse(EventInvitation invitation) => new(
        invitation.Id,
        invitation.EventId,
        invitation.InviterId,
        invitation.InviteeId,
        invitation.Status,
        invitation.CreatedAt,
        invitation.UpdatedAt);
}
