using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/me/profile")]
[Authorize]
public sealed class ProfileController(UserManager<ApplicationUser> users) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var user = await users.GetUserAsync(User);
        return user is null ? Unauthorized() : Ok(new { user.Id, user.DisplayName, user.Interests });
    }

    [HttpPatch]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Update(UpdateProfileRequest request)
    {
        var user = await users.GetUserAsync(User);
        if (user is null) return Unauthorized();

        var interests = request.Interests
            .Select(item => item.Trim())
            .Where(item => item.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(20)
            .ToList();
        if (interests.Any(item => item.Length > 40))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Interest names must be 40 characters or fewer" });

        user.DisplayName = request.DisplayName.Trim();
        user.Interests = interests;
        var result = await users.UpdateAsync(user);
        if (!result.Succeeded)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Profile update failed" });

        return Ok(new { user.Id, user.DisplayName, user.Interests });
    }
}
