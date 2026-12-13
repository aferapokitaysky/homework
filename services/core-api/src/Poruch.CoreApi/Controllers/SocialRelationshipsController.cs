using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1")]
[Authorize]
public sealed class SocialRelationshipsController(AppDbContext db) : ControllerBase
{
    [HttpPut("users/{userId:guid}/follow")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Follow(Guid userId, CancellationToken cancellationToken)
    {
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (currentUserId == userId) return BadRequest(new ProblemDetails { Status = 400, Title = "You cannot follow yourself" });
        if (!await UserExists(userId, cancellationToken)) return NotFound();
        if (await db.UserFollows.AnyAsync(item => item.FollowerId == currentUserId && item.FollowedId == userId, cancellationToken))
            return NoContent();

        db.UserFollows.Add(new UserFollow { FollowerId = currentUserId.Value, FollowedId = userId });
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return NoContent();
        }

        return NoContent();
    }

    [HttpDelete("users/{userId:guid}/follow")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Unfollow(Guid userId, CancellationToken cancellationToken)
    {
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (currentUserId == userId) return BadRequest(new ProblemDetails { Status = 400, Title = "You cannot unfollow yourself" });
        await db.UserFollows.Where(item => item.FollowerId == currentUserId && item.FollowedId == userId)
            .ExecuteDeleteAsync(cancellationToken);
        return NoContent();
    }

    [HttpGet("users/{userId:guid}/followers")]
    public Task<ActionResult<SocialConnectionPageResponse>> Followers(
        Guid userId, [FromQuery] int page = 1, [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default) =>
        ListConnections(userId, SocialList.Followers, page, pageSize, cancellationToken);

    [HttpGet("users/{userId:guid}/following")]
    public Task<ActionResult<SocialConnectionPageResponse>> Following(
        Guid userId, [FromQuery] int page = 1, [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default) =>
        ListConnections(userId, SocialList.Following, page, pageSize, cancellationToken);

    [HttpGet("users/{userId:guid}/friends")]
    public Task<ActionResult<SocialConnectionPageResponse>> Friends(
        Guid userId, [FromQuery] int page = 1, [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default) =>
        ListConnections(userId, SocialList.Friends, page, pageSize, cancellationToken);

    [HttpGet("friend-requests")]
    public async Task<ActionResult<SocialConnectionPageResponse>> FriendRequests(
        [FromQuery] string direction = "incoming", [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20, CancellationToken cancellationToken = default)
    {
        if (!TryGetPage(page, pageSize)) return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });
        if (direction is not ("incoming" or "outgoing"))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Direction must be incoming or outgoing" });

        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        var viewerId = currentUserId.Value;
        var requests = db.Friendships.AsNoTracking()
            .Where(item => item.Status == FriendshipStatus.Pending &&
                (direction == "incoming"
                    ? (item.UserIdA == viewerId || item.UserIdB == viewerId) && item.RequestedByUserId != viewerId
                    : item.RequestedByUserId == viewerId));
        var total = await requests.CountAsync(cancellationToken);
        var items = await requests
            .Join(db.Users.AsNoTracking(),
                item => item.RequestedByUserId == viewerId
                    ? (item.UserIdA == viewerId ? item.UserIdB : item.UserIdA)
                    : item.RequestedByUserId,
                user => user.Id,
                (item, user) => new { User = user, Request = item })
            .OrderByDescending(item => item.Request.CreatedAt)
            .ThenBy(item => item.Request.UserIdA).ThenBy(item => item.Request.UserIdB)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(item => new SocialUserResponse(item.User.Id, item.User.DisplayName, item.Request.CreatedAt))
            .ToListAsync(cancellationToken);

        return Ok(new SocialConnectionPageResponse(items, page, pageSize, total));
    }

    [HttpPost("users/{userId:guid}/friend-requests")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<FriendshipResponse>> RequestFriendship(Guid userId, CancellationToken cancellationToken)
    {
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (currentUserId == userId) return BadRequest(new ProblemDetails { Status = 400, Title = "You cannot add yourself as a friend" });
        if (!await UserExists(userId, cancellationToken)) return NotFound();

        var (userIdA, userIdB) = OrderPair(currentUserId.Value, userId);
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var relationshipRows = await db.Friendships
            .FromSqlInterpolated($"SELECT * FROM friendships WHERE \"UserIdA\" = {userIdA} AND \"UserIdB\" = {userIdB} FOR UPDATE")
            .ToListAsync(cancellationToken);
        var friendship = relationshipRows.SingleOrDefault();
        if (friendship is not null)
        {
            if (friendship.Status != FriendshipStatus.Rejected || friendship.RequestedByUserId == currentUserId)
                return Conflict(new ProblemDetails { Status = 409, Title = "A friend request or friendship already exists" });

            friendship.RequestedByUserId = currentUserId.Value;
            friendship.Status = FriendshipStatus.Pending;
            friendship.CreatedAt = DateTimeOffset.UtcNow;
            friendship.UpdatedAt = friendship.CreatedAt;
            await db.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return Ok(ToResponse(friendship));
        }

        friendship = new Friendship
        {
            UserIdA = userIdA,
            UserIdB = userIdB,
            RequestedByUserId = currentUserId.Value
        };
        db.Friendships.Add(friendship);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Conflict(new ProblemDetails { Status = 409, Title = "A friend request or friendship already exists" });
        }

        await transaction.CommitAsync(cancellationToken);
        return StatusCode(StatusCodes.Status201Created, ToResponse(friendship));
    }

    [HttpDelete("friend-requests/{userId:guid}")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> CancelFriendRequest(Guid userId, CancellationToken cancellationToken)
    {
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (currentUserId == userId)
            return BadRequest(new ProblemDetails { Status = 400, Title = "You cannot cancel a request to yourself" });

        var (userIdA, userIdB) = OrderPair(currentUserId.Value, userId);
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var relationshipRows = await db.Friendships
            .FromSqlInterpolated($"SELECT * FROM friendships WHERE \"UserIdA\" = {userIdA} AND \"UserIdB\" = {userIdB} FOR UPDATE")
            .ToListAsync(cancellationToken);
        var friendship = relationshipRows.SingleOrDefault();
        if (friendship is null || friendship.Status != FriendshipStatus.Pending ||
            friendship.RequestedByUserId != currentUserId)
            return NotFound();

        db.Friendships.Remove(friendship);
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    [HttpDelete("users/{userId:guid}/friend")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> RemoveFriend(Guid userId, CancellationToken cancellationToken)
    {
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (currentUserId == userId)
            return BadRequest(new ProblemDetails { Status = 400, Title = "You cannot remove yourself as a friend" });

        var (userIdA, userIdB) = OrderPair(currentUserId.Value, userId);
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var relationshipRows = await db.Friendships
            .FromSqlInterpolated($"SELECT * FROM friendships WHERE \"UserIdA\" = {userIdA} AND \"UserIdB\" = {userIdB} FOR UPDATE")
            .ToListAsync(cancellationToken);
        var friendship = relationshipRows.SingleOrDefault();
        if (friendship is null || friendship.Status != FriendshipStatus.Accepted)
            return NoContent();

        db.Friendships.Remove(friendship);
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    [HttpPatch("friend-requests/{userId:guid}")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<FriendshipResponse>> ModerateFriendship(
        Guid userId, ModerateFriendRequest request, CancellationToken cancellationToken)
    {
        if (request.Decision is not (FriendshipDecision.Accept or FriendshipDecision.Reject))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Decision must be Accept or Reject" });
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (currentUserId == userId) return BadRequest(new ProblemDetails { Status = 400, Title = "You cannot respond to your own friend request" });

        var (userIdA, userIdB) = OrderPair(currentUserId.Value, userId);
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var friendshipRows = await db.Friendships
            .FromSqlInterpolated($"SELECT * FROM friendships WHERE \"UserIdA\" = {userIdA} AND \"UserIdB\" = {userIdB} FOR UPDATE")
            .ToListAsync(cancellationToken);
        var friendship = friendshipRows.SingleOrDefault();
        if (friendship is null || friendship.Status != FriendshipStatus.Pending || friendship.RequestedByUserId == currentUserId)
            return NotFound();

        friendship.Status = request.Decision == FriendshipDecision.Accept
            ? FriendshipStatus.Accepted
            : FriendshipStatus.Rejected;
        friendship.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(ToResponse(friendship));
    }

    private async Task<ActionResult<SocialConnectionPageResponse>> ListConnections(
        Guid userId, SocialList list, int page, int pageSize, CancellationToken cancellationToken)
    {
        if (!TryGetPage(page, pageSize)) return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });
        var currentUserId = CurrentUserId();
        if (currentUserId is null) return Unauthorized();
        if (!await UserExists(userId, cancellationToken)) return NotFound();
        if (userId != currentUserId && !await AreFriends(currentUserId.Value, userId, cancellationToken))
            return NotFound();

        var connections = list switch
        {
            SocialList.Followers => db.UserFollows.AsNoTracking()
                .Where(item => item.FollowedId == userId)
                .Join(db.Users.AsNoTracking(), item => item.FollowerId, user => user.Id,
                    (item, user) => new { User = user, item.CreatedAt })
                .OrderBy(item => item.User.DisplayName).ThenBy(item => item.User.Id)
                .Select(item => new SocialUserResponse(item.User.Id, item.User.DisplayName, item.CreatedAt)),
            SocialList.Following => db.UserFollows.AsNoTracking()
                .Where(item => item.FollowerId == userId)
                .Join(db.Users.AsNoTracking(), item => item.FollowedId, user => user.Id,
                    (item, user) => new { User = user, item.CreatedAt })
                .OrderBy(item => item.User.DisplayName).ThenBy(item => item.User.Id)
                .Select(item => new SocialUserResponse(item.User.Id, item.User.DisplayName, item.CreatedAt)),
            _ => db.Friendships.AsNoTracking()
                .Where(item => item.Status == FriendshipStatus.Accepted &&
                    (item.UserIdA == userId || item.UserIdB == userId))
                .Join(db.Users.AsNoTracking(),
                    item => item.UserIdA == userId ? item.UserIdB : item.UserIdA,
                    user => user.Id,
                    (item, user) => new { User = user, item.UpdatedAt })
                .OrderBy(item => item.User.DisplayName).ThenBy(item => item.User.Id)
                .Select(item => new SocialUserResponse(item.User.Id, item.User.DisplayName, item.UpdatedAt))
        };
        var total = await connections.CountAsync(cancellationToken);
        var items = await connections.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(cancellationToken);
        return Ok(new SocialConnectionPageResponse(items, page, pageSize, total));
    }

    private Task<bool> UserExists(Guid userId, CancellationToken cancellationToken) =>
        db.Users.AsNoTracking().AnyAsync(item => item.Id == userId, cancellationToken);

    private Task<bool> AreFriends(Guid firstUserId, Guid secondUserId, CancellationToken cancellationToken)
    {
        var (userIdA, userIdB) = OrderPair(firstUserId, secondUserId);
        return db.Friendships.AsNoTracking().AnyAsync(item => item.UserIdA == userIdA &&
            item.UserIdB == userIdB && item.Status == FriendshipStatus.Accepted, cancellationToken);
    }

    private Guid? CurrentUserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static bool TryGetPage(int page, int pageSize) => page >= 1 && pageSize is >= 1 and <= 50;

    private static (Guid UserIdA, Guid UserIdB) OrderPair(Guid first, Guid second) =>
        first.CompareTo(second) < 0 ? (first, second) : (second, first);

    private static FriendshipResponse ToResponse(Friendship item) => new(
        item.UserIdA, item.UserIdB, item.RequestedByUserId, item.Status, item.CreatedAt, item.UpdatedAt);

    private enum SocialList { Followers, Following, Friends }
}
