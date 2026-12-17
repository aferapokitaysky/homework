using System.Globalization;
using System.Security.Claims;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Microsoft.AspNetCore.RateLimiting;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/users")]
[Authorize]
public sealed class PublicProfilesController(
    AppDbContext db,
    TimeProvider timeProvider,
    IAvatarObjectStore avatars) : ControllerBase
{
    [HttpGet("{userId:guid}/profile")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<ActionResult<PublicProfileResponse>> Get(Guid userId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var viewerId))
            return Unauthorized();

        var profile = await db.Users.AsNoTracking()
            .Where(user => user.Id == userId)
            .Select(user => new
            {
                user.Id,
                user.DisplayName,
                user.Interests,
                user.ShowInterestsOnProfile,
                user.ShowEventHistoryOnProfile,
                user.Bio,
                user.AvatarObjectKey,
                Contacts = new
                {
                    IsVisible = user.ShowContactsToFriendsAndParticipants && viewerId != userId &&
                    (db.Friendships.Any(friendship => friendship.Status == FriendshipStatus.Accepted &&
                        ((friendship.UserIdA == viewerId && friendship.UserIdB == user.Id) ||
                         (friendship.UserIdB == viewerId && friendship.UserIdA == user.Id))) ||
                     db.ParticipationRequests.Any(request => request.UserId == viewerId &&
                        request.Status == ParticipationStatus.Approved &&
                        db.Events.Any(eventRecord => eventRecord.Id == request.EventId &&
                            eventRecord.OrganizerId == user.Id &&
                            eventRecord.Visibility == EventVisibility.Public &&
                            eventRecord.Status == EventStatus.Published))),
                    user.ContactEmail,
                    Phone = user.ContactPhone,
                    Telegram = user.ContactTelegram
                }
            })
            .SingleOrDefaultAsync(cancellationToken);
        if (profile is null) return NotFound();

        var isFollowing = viewerId != userId && await db.UserFollows.AsNoTracking()
            .AnyAsync(follow => follow.FollowerId == viewerId && follow.FollowedId == userId, cancellationToken);

        var friendshipStatus = "None";
        if (viewerId != userId)
        {
            var (userIdA, userIdB) = OrderPair(viewerId, userId);
            var friendship = await db.Friendships.AsNoTracking()
                .Where(item => item.UserIdA == userIdA && item.UserIdB == userIdB)
                .Select(item => new { item.Status, item.RequestedByUserId })
                .SingleOrDefaultAsync(cancellationToken);

            friendshipStatus = friendship?.Status switch
            {
                FriendshipStatus.Accepted => "Accepted",
                FriendshipStatus.Pending when friendship.RequestedByUserId == viewerId => "PendingOutgoing",
                FriendshipStatus.Pending => "PendingIncoming",
                _ => "None"
            };
        }

        var organizerRatings = await db.EventReviews.AsNoTracking()
            .Where(review => review.Visibility == EventReviewVisibility.Public &&
                review.ModerationStatus == EventReviewModerationStatus.Approved &&
                db.Events.Any(eventRecord => eventRecord.Id == review.EventId && eventRecord.OrganizerId == userId))
            .GroupBy(_ => 1)
            .Select(group => new
            {
                Count = group.Count(),
                Average = group.Average(review => (double)review.OrganizerRating)
            })
            .SingleOrDefaultAsync(cancellationToken);

        IReadOnlyList<PublicProfileEventHistoryItem>? eventHistory = null;
        if (profile.ShowEventHistoryOnProfile)
        {
            var now = timeProvider.GetUtcNow();
            var history = await db.Events.AsNoTracking()
                .Where(eventRecord => eventRecord.EndsAt <= now &&
                    eventRecord.Visibility == EventVisibility.Public &&
                    eventRecord.Status == EventStatus.Published &&
                    (eventRecord.OrganizerId == userId ||
                     db.ParticipationRequests.Any(request => request.EventId == eventRecord.Id &&
                         request.UserId == userId && request.Status == ParticipationStatus.Approved)))
                .OrderByDescending(eventRecord => eventRecord.StartsAt)
                .ThenBy(eventRecord => eventRecord.Id)
                .Take(20)
                .Select(eventRecord => new
                {
                    eventRecord.Id,
                    eventRecord.OrganizerId,
                    eventRecord.Title,
                    eventRecord.Category,
                    eventRecord.StartsAt,
                    eventRecord.CoverObjectKey,
                    eventRecord.GalleryPhotoIds
                })
                .ToListAsync(cancellationToken);

            eventHistory = history.Select(eventRecord => new PublicProfileEventHistoryItem(
                eventRecord.Id,
                CreateEventSlug(eventRecord.Title, eventRecord.Id),
                eventRecord.Title,
                eventRecord.Category,
                eventRecord.StartsAt,
                eventRecord.OrganizerId == userId ? "Organizer" : "Participant",
                eventRecord.CoverObjectKey is null ? null : $"/api/v1/events/{eventRecord.Id:D}/cover",
                eventRecord.GalleryPhotoIds.Select(id => $"/api/v1/events/{eventRecord.Id:D}/photos/{id:D}").ToArray()))
                .ToArray();
        }

        return Ok(new PublicProfileResponse(
            profile.Id,
            profile.DisplayName,
            profile.ShowInterestsOnProfile ? profile.Interests : null,
            isFollowing,
            friendshipStatus,
            organizerRatings?.Average,
            organizerRatings?.Count ?? 0,
            profile.Contacts.IsVisible ? profile.Contacts.ContactEmail : null,
            profile.Contacts.IsVisible ? profile.Contacts.Phone : null,
            profile.Contacts.IsVisible ? profile.Contacts.Telegram : null,
            eventHistory,
            profile.Bio,
            profile.AvatarObjectKey is null ? null : $"/api/v1/users/{profile.Id:D}/avatar"));
    }

    [HttpGet("{userId:guid}/avatar")]
    [AllowAnonymous]
    [EnableRateLimiting("avatar-read")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Avatar(Guid userId, CancellationToken cancellationToken)
    {
        var key = await db.Users.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => user.AvatarObjectKey).SingleOrDefaultAsync(cancellationToken);
        if (key is null) return NotFound();
        var content = await avatars.GetAsync(key, cancellationToken);
        if (content is null) return NotFound();
        Response.Headers.CacheControl = "no-store";
        Response.Headers.Pragma = "no-cache";
        return File(content, "image/webp");
    }

    private static string CreateEventSlug(string title, Guid eventId)
    {
        var value = Regex.Replace(title.ToLower(new CultureInfo("uk-UA")).Normalize(NormalizationForm.FormC),
            @"[^\p{L}\p{N}]+", "-").Trim('-');
        var builder = new StringBuilder();
        foreach (var rune in value.EnumerateRunes().Take(72))
            builder.Append(rune.ToString());

        var slug = builder.ToString().TrimEnd('-');
        return $"{(slug.Length == 0 ? "event" : slug)}-{eventId.ToString().ToLowerInvariant()}";
    }

    private static (Guid UserIdA, Guid UserIdB) OrderPair(Guid first, Guid second) =>
        first.CompareTo(second) < 0 ? (first, second) : (second, first);
}
