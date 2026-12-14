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
        return user is null ? Unauthorized() : Ok(ToResponse(user));
    }

    [HttpPatch]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Update(UpdateProfileRequest request)
    {
        var user = await users.GetUserAsync(User);
        if (user is null) return Unauthorized();

        if (string.IsNullOrWhiteSpace(request.DisplayName) || request.Interests is null || request.Interests.Count > 20 ||
            request.Interests.Any(item => item is null || item.Trim().Length > 40))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid profile fields" });

        var displayName = request.DisplayName.Trim();
        if (displayName.Length is < 2 or > 80)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Display name must contain between 2 and 80 characters" });

        var interests = request.Interests
            .Select(item => item.Trim())
            .Where(item => item.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(20)
            .ToList();
        if (interests.Any(item => item.Length > 40))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Interest names must be 40 characters or fewer" });

        user.DisplayName = displayName;
        user.Interests = interests;
        user.ShowInterestsOnProfile = request.ShowInterestsOnProfile;
        var result = await users.UpdateAsync(user);
        if (!result.Succeeded)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Profile update failed" });

        return Ok(ToResponse(user));
    }

    private static ProfileResponse ToResponse(ApplicationUser user) =>
        new(user.Id, user.DisplayName, user.Interests, user.ShowInterestsOnProfile);
}
