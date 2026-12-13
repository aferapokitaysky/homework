using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Security;

public static class GoogleLogin
{
    public const string ErrorPath = "/?auth=error";
    private const string StartPath = "/api/v1/auth/google";
    private const string CallbackPath = StartPath + "/callback";

    public static Uri? AddGoogleLogin(this IServiceCollection services, IConfiguration configuration, IHostEnvironment environment)
    {
        var clientId = configuration["Google:ClientId"];
        var clientSecret = configuration["Google:ClientSecret"];
        if (string.IsNullOrWhiteSpace(clientId) || string.IsNullOrWhiteSpace(clientSecret)) return null;

        if (!Uri.TryCreate(configuration["Google:Origin"], UriKind.Absolute, out var origin)
            || (origin.Scheme != Uri.UriSchemeHttps &&
                !(environment.IsDevelopment() && origin.Scheme == Uri.UriSchemeHttp && origin.IsLoopback))
            || origin.Host.Length == 0 || origin.UserInfo.Length != 0 || origin.PathAndQuery != "/" || origin.Fragment.Length != 0)
            return null;

        services.AddScoped<GoogleAccountService>();
        services.AddAuthentication().AddGoogle(options =>
        {
            options.ClientId = clientId;
            options.ClientSecret = clientSecret;
            options.CallbackPath = CallbackPath;
            options.UserInformationEndpoint = "https://openidconnect.googleapis.com/v1/userinfo";
            options.UsePkce = true;
            options.SaveTokens = false;
            options.BackchannelTimeout = TimeSpan.FromSeconds(10);
            options.CorrelationCookie.SameSite = SameSiteMode.Lax;
            options.CorrelationCookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            options.ClaimActions.MapJsonKey("email_verified", "email_verified");
            options.ClaimActions.MapJsonKey("sub", "sub");
            options.Events.OnTicketReceived = async context =>
            {
                context.HandleResponse();
                var accounts = context.HttpContext.RequestServices.GetRequiredService<GoogleAccountService>();
                var success = context.Principal is not null && await accounts.SignInAsync(context.Principal);
                context.Response.Redirect(success ? "/" : ErrorPath);
            };
            options.Events.OnRemoteFailure = context =>
            {
                context.HandleResponse();
                context.Response.Redirect(ErrorPath);
                return Task.CompletedTask;
            };
        });
        return origin;
    }

    public static void UseGoogleOrigin(this IApplicationBuilder app, Uri origin)
    {
        // При обмене кода Google требует тот же публичный URI, что и при начале входа.
        app.Use(async (context, next) =>
        {
            var request = context.Request;
            if (request.Path == StartPath || request.Path == CallbackPath)
            {
                request.Scheme = origin.Scheme;
                request.Host = HostString.FromUriComponent(origin);
                request.PathBase = PathString.Empty;
            }
            await next(context);
        });
    }
}

public sealed class GoogleAccountService(
    UserManager<ApplicationUser> users,
    SignInManager<ApplicationUser> signIn,
    AppDbContext db,
    ILogger<GoogleAccountService> logger)
{
    public async Task<bool> SignInAsync(ClaimsPrincipal principal)
    {
        var subject = principal.FindFirstValue("sub");
        var email = principal.FindFirstValue(ClaimTypes.Email)?.Trim();
        if (string.IsNullOrWhiteSpace(subject) || subject.Length > 255 ||
            string.IsNullOrWhiteSpace(email) || email.Length > 256 ||
            !bool.TryParse(principal.FindFirstValue("email_verified"), out var verified) || !verified)
            return false;

        const string provider = GoogleDefaults.AuthenticationScheme;
        try
        {
            if (await users.FindByLoginAsync(provider, subject) is null)
            {
                if (await users.FindByEmailAsync(email) is not null) return false;
                var name = principal.FindFirstValue(ClaimTypes.Name)?.Trim();
                var account = new ApplicationUser
                {
                    Id = Guid.NewGuid(),
                    UserName = email,
                    Email = email,
                    EmailConfirmed = true,
                    DisplayName = name is { Length: > 0 and <= 80 } ? name : "Користувач"
                };
                await using var transaction = await db.Database.BeginTransactionAsync();
                if (!(await users.CreateAsync(account)).Succeeded ||
                    !(await users.AddToRoleAsync(account, "user")).Succeeded ||
                    !(await users.AddLoginAsync(account, new UserLoginInfo(provider, subject, provider))).Succeeded)
                    return false;
                await transaction.CommitAsync();
            }

            var result = await signIn.ExternalLoginSignInAsync(provider, subject, isPersistent: false);
            return result.Succeeded;
        }
        catch (DbUpdateException)
        {
            logger.LogWarning("Unable to save Google account.");
            return false;
        }
    }
}
