using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Security;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1")]
public sealed class AuthController(
    UserManager<ApplicationUser> users,
    SignInManager<ApplicationUser> signInManager,
    IAntiforgery antiforgery,
    IJwtTokenService tokenService) : ControllerBase
{
    [HttpGet("auth/providers")]
    [AllowAnonymous]
    public async Task<IActionResult> Providers([FromServices] IAuthenticationSchemeProvider schemes)
    {
        var google = await schemes.GetSchemeAsync(GoogleDefaults.AuthenticationScheme) is not null;
        return Ok(new { google });
    }

    [HttpGet("auth/google")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Google([FromServices] IAuthenticationSchemeProvider schemes)
    {
        if (await schemes.GetSchemeAsync(GoogleDefaults.AuthenticationScheme) is null)
            return LocalRedirect(GoogleLogin.ErrorPath);

        return Challenge(new AuthenticationProperties { RedirectUri = "/" }, GoogleDefaults.AuthenticationScheme);
    }

    [HttpGet("auth/google/callback")]
    [AllowAnonymous]
    public IActionResult GoogleUnavailable() => LocalRedirect(GoogleLogin.ErrorPath);

    [HttpPost("auth/realtime-token")]
    [Authorize(AuthenticationSchemes = "Identity.Application")]
    [ValidateAntiForgeryToken]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> RealtimeToken()
    {
        var user = await users.GetUserAsync(User);
        if (user is null || await users.IsLockedOutAsync(user)) return Unauthorized();

        var token = await tokenService.CreateAsync(user);
        return Ok(new { accessToken = token.Token, token.ExpiresAt });
    }

    [HttpGet("auth/csrf")]
    [AllowAnonymous]
    public IActionResult GetCsrfToken()
    {
        var tokens = antiforgery.GetAndStoreTokens(HttpContext);
        return Ok(new { token = tokens.RequestToken });
    }

    [HttpPost("auth/register")]
    [AllowAnonymous]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Register(RegisterRequest request)
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = request.Email.Trim(),
            Email = request.Email.Trim(),
            DisplayName = request.DisplayName.Trim(),
            EmailConfirmed = false
        };

        var result = await users.CreateAsync(user, request.Password);
        if (!result.Succeeded)
        {
            return BadRequest(new ValidationProblemDetails(
                result.Errors.ToDictionary(error => error.Code, error => new[] { error.Description }))
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Registration failed"
            });
        }

        var roleResult = await users.AddToRoleAsync(user, "user");
        if (!roleResult.Succeeded)
        {
            await users.DeleteAsync(user);
            return Problem(statusCode: 500, title: "Unable to initialize user role");
        }

        await signInManager.SignInAsync(user, isPersistent: false);
        var response = await CreateAuthResponse(user);
        return Created("/api/v1/me", response);
    }

    [HttpPost("auth/login")]
    [AllowAnonymous]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Login(LoginRequest request)
    {
        var user = await users.FindByEmailAsync(request.Email.Trim());
        if (user is null)
        {
            return Unauthorized(new ProblemDetails { Status = 401, Title = "Invalid credentials" });
        }

        var result = await signInManager.PasswordSignInAsync(user, request.Password, isPersistent: false, lockoutOnFailure: true);
        if (!result.Succeeded)
        {
            return Unauthorized(new ProblemDetails { Status = 401, Title = "Invalid credentials" });
        }

        return Ok(await CreateAuthResponse(user));
    }

    [HttpPost("auth/logout")]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout()
    {
        await signInManager.SignOutAsync();
        return NoContent();
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<IActionResult> Me()
    {
        var user = await users.GetUserAsync(User);
        return user is null
            ? Unauthorized()
            : Ok(new UserResponse(user.Id, user.Email!, user.DisplayName, (await users.GetRolesAsync(user)).ToArray()));
    }

    private async Task<AuthResponse> CreateAuthResponse(ApplicationUser user)
    {
        var token = await tokenService.CreateAsync(user);
        var profile = new UserResponse(user.Id, user.Email!, user.DisplayName, (await users.GetRolesAsync(user)).ToArray());
        return new AuthResponse(profile, token.Token, token.ExpiresAt);
    }
}
