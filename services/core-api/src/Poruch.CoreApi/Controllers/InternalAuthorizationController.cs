using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/internal/authorization/events")]
[Authorize]
public sealed class InternalAuthorizationController(AppDbContext db, IConfiguration configuration) : ControllerBase
{
    [HttpPost("{eventId:guid}/chat")]
    public async Task<IActionResult> CheckChatMembership(Guid eventId)
    {
        var expected = configuration["Internal:ServiceToken"];
        var supplied = Request.Headers["X-Service-Token"].ToString();
        if (string.IsNullOrEmpty(expected))
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: "Internal service authentication is not configured");
        if (!FixedTimeEquals(expected, supplied)) return Unauthorized();

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        var eventRecord = await db.Events.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Id == eventId && item.Status == EventStatus.Published);
        if (eventRecord is null) return NotFound(new { allowed = false });

        var isOrganizer = eventRecord.OrganizerId == userId;
        var isApproved = await db.ParticipationRequests.AsNoTracking().AnyAsync(item =>
            item.EventId == eventId && item.UserId == userId && item.Status == ParticipationStatus.Approved);
        return Ok(new { allowed = isOrganizer || isApproved });
    }

    private static bool FixedTimeEquals(string expected, string supplied)
    {
        var expectedBytes = Encoding.UTF8.GetBytes(expected);
        var suppliedBytes = Encoding.UTF8.GetBytes(supplied);
        return expectedBytes.Length == suppliedBytes.Length &&
               CryptographicOperations.FixedTimeEquals(expectedBytes, suppliedBytes);
    }
}
