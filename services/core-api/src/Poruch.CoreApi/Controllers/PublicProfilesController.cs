using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/users")]
[Authorize]
public sealed class PublicProfilesController(AppDbContext db) : ControllerBase
{
    [HttpGet("{userId:guid}/profile")]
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
                user.ShowInterestsOnProfile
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

        return Ok(new PublicProfileResponse(
            profile.Id,
            profile.DisplayName,
            profile.ShowInterestsOnProfile ? profile.Interests : null,
            isFollowing,
            friendshipStatus,
            organizerRatings?.Average,
            organizerRatings?.Count ?? 0));
    }

    private static (Guid UserIdA, Guid UserIdB) OrderPair(Guid first, Guid second) =>
        first.CompareTo(second) < 0 ? (first, second) : (second, first);
}
