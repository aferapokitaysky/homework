using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Services;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/event-demands")]
public sealed class EventDemandsController(
    AppDbContext db,
    IOptions<EventDemandOptions> options,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<EventDemandPageResponse>> List(
        [FromQuery] string? city,
        [FromQuery] string? category,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        if (page < 1 || pageSize is < 1 or > 50 || city is { Length: > 100 } || category is { Length: > 60 })
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid event demand filters" });

        var cityKey = string.IsNullOrWhiteSpace(city) ? null : EventDemandConcept.Normalize(city);
        var categoryKey = string.IsNullOrWhiteSpace(category) ? null : EventDemandConcept.Normalize(category);
        var viewerId = CurrentUserId();
        var viewerUserId = viewerId.GetValueOrDefault();
        var query = db.EventDemands.AsNoTracking();
        if (cityKey is not null) query = query.Where(item => item.CityKey == cityKey);
        if (categoryKey is not null) query = query.Where(item => item.CategoryKey == categoryKey);

        var total = await query.CountAsync(cancellationToken);
        var items = await query
            .Select(item => new
            {
                Demand = item,
                VoteCount = db.EventDemandVotes.Count(vote => vote.EventDemandId == item.Id),
                HasVoted = viewerId.HasValue && db.EventDemandVotes.Any(vote =>
                    vote.EventDemandId == item.Id && vote.UserId == viewerUserId)
            })
            .OrderByDescending(item => item.VoteCount)
            .ThenByDescending(item => item.Demand.CreatedAt)
            .ThenBy(item => item.Demand.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(item => new EventDemandResponse(
                item.Demand.Id,
                item.Demand.Title,
                item.Demand.Category,
                item.Demand.City,
                item.VoteCount,
                item.HasVoted,
                item.Demand.CreatedAt))
            .ToListAsync(cancellationToken);

        return Ok(new EventDemandPageResponse(items, page, pageSize, total));
    }

    [HttpGet("{demandId:guid}")]
    [AllowAnonymous]
    public async Task<ActionResult<EventDemandResponse>> Get(Guid demandId, CancellationToken cancellationToken)
    {
        var demand = await db.EventDemands.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == demandId, cancellationToken);
        if (demand is null) return NotFound();
        return Ok(await ToResponse(demand, CurrentUserId(), cancellationToken));
    }

    [HttpPost]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("event-demand-creation")]
    public async Task<ActionResult<EventDemandResponse>> Create(
        CreateEventDemandRequest request,
        CancellationToken cancellationToken)
    {
        var title = request.Title.Trim();
        var category = request.Category.Trim();
        var city = request.City.Trim();
        var titleKey = EventDemandConcept.Normalize(title);
        var categoryKey = EventDemandConcept.Normalize(category);
        var cityKey = EventDemandConcept.Normalize(city);
        if (titleKey.Length < 3 || categoryKey.Length < 2 || cityKey.Length < 2)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Demand fields must contain non-whitespace text" });

        var existing = await FindByConcept(titleKey, categoryKey, cityKey, cancellationToken);
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        if (existing is not null) return Ok(await ToResponse(existing, userId, cancellationToken));

        var demand = new EventDemand
        {
            Id = Guid.NewGuid(),
            Title = title,
            TitleKey = titleKey,
            Category = category,
            CategoryKey = categoryKey,
            City = city,
            CityKey = cityKey,
            CreatedByUserId = userId.Value,
            CreatedAt = timeProvider.GetUtcNow()
        };

        db.EventDemands.Add(demand);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (IsUniqueViolation(exception))
        {
            db.Entry(demand).State = EntityState.Detached;
            var concurrentDemand = await FindByConcept(titleKey, categoryKey, cityKey, cancellationToken);
            if (concurrentDemand is null) throw;
            return Ok(await ToResponse(concurrentDemand, userId, cancellationToken));
        }

        return Created($"/api/v1/event-demands/{demand.Id}", await ToResponse(demand, userId, cancellationToken));
    }

    [HttpPut("{demandId:guid}/vote")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("event-demand-voting")]
    public async Task<IActionResult> Vote(Guid demandId, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var demand = await LockDemand(demandId, cancellationToken);
        if (demand is null) return NotFound();

        var exists = await db.EventDemandVotes.AnyAsync(
            vote => vote.EventDemandId == demandId && vote.UserId == userId.Value,
            cancellationToken);
        if (exists)
        {
            await transaction.CommitAsync(cancellationToken);
            return NoContent();
        }

        var now = timeProvider.GetUtcNow();
        db.EventDemandVotes.Add(new EventDemandVote
        {
            EventDemandId = demandId,
            UserId = userId.Value,
            CreatedAt = now
        });
        await db.SaveChangesAsync(cancellationToken);

        var voteCount = await db.EventDemandVotes.CountAsync(vote => vote.EventDemandId == demandId, cancellationToken);
        if (voteCount == options.Value.NotificationThreshold)
        {
            db.OutboxEvents.Add(new OutboxEvent
            {
                Id = Guid.NewGuid(),
                EventType = "event-demand.threshold-reached",
                AggregateId = demandId,
                CreatedAt = now,
                NextAttemptAt = now
            });
            await db.SaveChangesAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    [HttpDelete("{demandId:guid}/vote")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("event-demand-voting")]
    public async Task<IActionResult> Unvote(Guid demandId, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        if (userId is null) return Unauthorized();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var demand = await LockDemand(demandId, cancellationToken);
        if (demand is not null)
        {
            await db.EventDemandVotes
                .Where(vote => vote.EventDemandId == demandId && vote.UserId == userId.Value)
                .ExecuteDeleteAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    private Task<EventDemand?> FindByConcept(
        string titleKey,
        string categoryKey,
        string cityKey,
        CancellationToken cancellationToken) => db.EventDemands.AsNoTracking().SingleOrDefaultAsync(item =>
            item.TitleKey == titleKey && item.CategoryKey == categoryKey && item.CityKey == cityKey,
            cancellationToken);

    private Task<EventDemand?> LockDemand(Guid id, CancellationToken cancellationToken) =>
        db.EventDemands.FromSqlInterpolated($"SELECT * FROM event_demands WHERE \"Id\" = {id} FOR UPDATE")
            .SingleOrDefaultAsync(cancellationToken);

    private async Task<EventDemandResponse> ToResponse(
        EventDemand demand,
        Guid? viewerId,
        CancellationToken cancellationToken)
    {
        var count = await db.EventDemandVotes.CountAsync(vote => vote.EventDemandId == demand.Id, cancellationToken);
        var hasVoted = viewerId.HasValue && await db.EventDemandVotes.AnyAsync(vote =>
            vote.EventDemandId == demand.Id && vote.UserId == viewerId.Value, cancellationToken);
        return new EventDemandResponse(
            demand.Id, demand.Title, demand.Category, demand.City, count, hasVoted, demand.CreatedAt);
    }

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static bool IsUniqueViolation(DbUpdateException exception) =>
        exception.InnerException is Npgsql.PostgresException { SqlState: Npgsql.PostgresErrorCodes.UniqueViolation };
}
