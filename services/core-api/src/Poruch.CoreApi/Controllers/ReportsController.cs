using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1")]
public sealed class ReportsController(AppDbContext db, UserManager<ApplicationUser> users) : ControllerBase
{
    [HttpPost("reports")]
    [Authorize]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("reports")]
    public async Task<ActionResult<ReportResponse>> Create(CreateReportRequest request)
    {
        var targetExists = request.TargetType switch
        {
            ReportTargetType.Event => await db.Events.AnyAsync(item => item.Id == request.TargetId),
            ReportTargetType.Profile => await users.FindByIdAsync(request.TargetId.ToString()) is not null,
            _ => false
        };
        if (!targetExists) return NotFound();

        var report = new Report
        {
            ReporterId = CurrentUserId(),
            TargetType = request.TargetType,
            TargetId = request.TargetId,
            Reason = request.Reason.Trim()
        };
        db.Reports.Add(report);
        await db.SaveChangesAsync();
        return Created($"/api/v1/admin/reports/{report.Id}", ToResponse(report));
    }

    [HttpGet("admin/reports")]
    [Authorize(Roles = "admin,moderator")]
    public async Task<ActionResult<PageResponse<ReportResponse>>> List([FromQuery] int page = 1, [FromQuery] int pageSize = 20)
    {
        if (page < 1 || pageSize is < 1 or > 50 || page > int.MaxValue / pageSize)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });

        var query = db.Reports.AsNoTracking().OrderBy(report => report.CreatedAt);
        var total = await query.CountAsync();
        var items = (await query.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync()).Select(ToResponse).ToArray();
        return Ok(new PageResponse<ReportResponse>(items, page, pageSize, total));
    }

    [HttpGet("admin/reports/{reportId:guid}/history")]
    [Authorize(Roles = "admin,moderator")]
    public async Task<ActionResult<PageResponse<ModerationDecisionAuditResponse>>> History(
        Guid reportId, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
    {
        if (page < 1 || pageSize is < 1 or > 50 || page > int.MaxValue / pageSize)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid pagination" });

        if (!await db.Reports.AsNoTracking().AnyAsync(report => report.Id == reportId)) return NotFound();

        var query = db.ModerationDecisionAudits.AsNoTracking()
            .Where(item => item.ReportId == reportId)
            .OrderByDescending(item => item.CreatedAt)
            .ThenByDescending(item => item.Id);
        var total = await query.CountAsync();
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize)
            .Select(item => new ModerationDecisionAuditResponse(
                item.Id, item.ReportId, item.ActorId, item.OldStatus, item.NewStatus, item.CreatedAt))
            .ToArrayAsync();
        return Ok(new PageResponse<ModerationDecisionAuditResponse>(items, page, pageSize, total));
    }

    [HttpPatch("admin/reports/{reportId:guid}")]
    [Authorize(Roles = "admin,moderator")]
    [ValidateAntiForgeryToken]
    public async Task<ActionResult<ReportResponse>> Moderate(Guid reportId, ModerateReportRequest request)
    {
        if (request.Status is not (ReportStatus.Resolved or ReportStatus.Dismissed))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Status must be Resolved or Dismissed" });

        await using var transaction = await db.Database.BeginTransactionAsync();
        var report = await db.Reports
            .FromSqlInterpolated($"SELECT * FROM reports WHERE \"Id\" = {reportId} FOR UPDATE")
            .SingleOrDefaultAsync();
        if (report is null) return NotFound();
        if (report.Status != ReportStatus.Open)
            return Conflict(new ProblemDetails { Status = 409, Title = "Report has already been moderated" });

        var actorId = CurrentUserId();
        var oldStatus = report.Status;
        report.Status = request.Status;
        report.Resolution = request.Resolution.Trim();
        report.ModeratorId = actorId;
        report.ResolvedAt = DateTimeOffset.UtcNow;
        db.ModerationDecisionAudits.Add(new ModerationDecisionAudit
        {
            ReportId = report.Id,
            ActorId = actorId,
            OldStatus = oldStatus,
            NewStatus = request.Status,
            CreatedAt = report.ResolvedAt.Value
        });
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return Ok(ToResponse(report));
    }

    private Guid CurrentUserId() => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static ReportResponse ToResponse(Report report) => new(
        report.Id, report.ReporterId, report.TargetType, report.TargetId, report.Reason,
        report.Status, report.ModeratorId, report.Resolution, report.CreatedAt, report.ResolvedAt);
}
