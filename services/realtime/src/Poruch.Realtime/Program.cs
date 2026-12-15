using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Poruch.Realtime.Authentication;
using Poruch.Realtime.Data;
using Poruch.Realtime.Health;
using Poruch.Realtime.Hubs;
using Poruch.Realtime.Membership;
using Poruch.Realtime.Messaging;
using Poruch.Realtime.RateLimiting;
using Poruch.Realtime.Security;
using StackExchange.Redis;

var builder = WebApplication.CreateBuilder(args);

var postgres = builder.Configuration.GetConnectionString("Realtime")
    ?? throw new InvalidOperationException("ConnectionStrings:Realtime is required.");
var redis = builder.Configuration.GetConnectionString("Redis")
    ?? throw new InvalidOperationException("ConnectionStrings:Redis is required.");
var coreBaseUrl = builder.Configuration["Core:BaseUrl"]
    ?? throw new InvalidOperationException("Core:BaseUrl is required.");
var serviceToken = builder.Configuration["Core:ServiceToken"]
    ?? throw new InvalidOperationException("Core:ServiceToken is required.");
var connectionLimitKey = builder.Configuration["Realtime:ConnectionLimitKey"] ?? serviceToken;
var cookieEnabled = builder.Configuration.GetValue<bool>("Auth:Cookie:Enabled");
var allowedOrigins = builder.Configuration.GetSection("AllowedOrigins").Get<string[]>() ?? [];

if (!Uri.TryCreate(coreBaseUrl, UriKind.Absolute, out var coreUri))
{
    throw new InvalidOperationException("Core:BaseUrl must be an absolute URL.");
}

if (builder.Environment.IsProduction())
{
    if (serviceToken.Length < 32)
    {
        throw new InvalidOperationException("Core:ServiceToken must contain at least 32 characters in production.");
    }

    if (connectionLimitKey.Length < 32)
    {
        throw new InvalidOperationException("Realtime:ConnectionLimitKey must contain at least 32 characters in production.");
    }

    if (postgres.Contains("poruch-local-password", StringComparison.Ordinal))
    {
        throw new InvalidOperationException("The local PostgreSQL password must be replaced in production.");
    }

    if (allowedOrigins.Length == 0 || allowedOrigins.Any(origin =>
            !Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps))
    {
        throw new InvalidOperationException("AllowedOrigins must contain HTTPS origins in production.");
    }
}

if (allowedOrigins.Any(origin => !HubOriginPolicy.IsAllowed(origin, [origin])))
{
    throw new InvalidOperationException("AllowedOrigins must contain valid HTTP or HTTPS origins without paths, credentials, queries, or fragments.");
}

if (cookieEnabled)
{
    var keyDirectory = builder.Configuration["Auth:Cookie:KeyDirectory"]
        ?? throw new InvalidOperationException("Auth:Cookie:KeyDirectory is required when cookie authentication is enabled.");
    var applicationName = builder.Configuration["Auth:Cookie:ApplicationName"]
        ?? throw new InvalidOperationException("Auth:Cookie:ApplicationName is required when cookie authentication is enabled.");

    Directory.CreateDirectory(keyDirectory);
    builder.Services.AddDataProtection()
        .PersistKeysToFileSystem(new DirectoryInfo(keyDirectory))
        .SetApplicationName(applicationName);
}

var redisConnection = await ConnectionMultiplexer.ConnectAsync(redis);
builder.Services.AddSingleton<IConnectionMultiplexer>(redisConnection);
builder.Services.AddSingleton<IConnectionSlotStore, RedisConnectionSlotStore>();
builder.Services.AddSingleton<IConnectionSlotService, ConnectionSlotService>();
builder.Services.AddDbContext<RealtimeDbContext>(options => options.UseNpgsql(postgres));
builder.Services.AddMemoryCache();
builder.Services.Configure<RabbitMqOptions>(builder.Configuration.GetSection("RabbitMQ"));
builder.Services.AddSingleton<RoomConnectionRegistry>();
builder.Services.AddScoped<ParticipationDecisionNotificationHandler>();
builder.Services.AddScoped<ReviewRequestNotificationHandler>();
builder.Services.AddSingleton<IUserNotificationSender, SignalRUserNotificationSender>();
builder.Services.AddSingleton<IReviewRequestNotificationSender, SignalRReviewRequestNotificationSender>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHostedService<DomainEventConsumerService>();
builder.Services.AddHttpClient("core", client =>
{
    client.BaseAddress = coreUri;
    client.Timeout = TimeSpan.FromSeconds(3);
});
builder.Services.AddSingleton<JwksKeyStore>();
builder.Services.AddHostedService(serviceProvider => serviceProvider.GetRequiredService<JwksKeyStore>());
builder.Services.AddSingleton<ICoreMembershipClient, CoreMembershipClient>();
builder.Services.AddSingleton<IMessageRateLimiter, RedisMessageRateLimiter>();
builder.Services.AddScoped<ChatMessageStore>();
builder.Services.AddScoped<ChatMessageService>();
builder.Services.AddHealthChecks()
    .AddCheck<RealtimeReadinessCheck>("realtime-dependencies");
builder.Services.AddCors(options => options.AddPolicy("web", policy =>
{
    policy.WithOrigins(allowedOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials();
}));

var authentication = builder.Services.AddAuthentication(options =>
    {
        options.DefaultAuthenticateScheme = RealtimeAuthSelector.Scheme;
        options.DefaultChallengeScheme = RealtimeAuthSelector.Scheme;
    })
    .AddPolicyScheme(RealtimeAuthSelector.Scheme, "Core JWT or optional Identity cookie", options =>
    {
        options.ForwardDefaultSelector = context => RealtimeAuthSelector.Select(
            context.Request.Path,
            context.Request.Headers["Authorization"],
            context.Request.Query["access_token"],
            context.Request.Cookies.ContainsKey("poruch.session"),
            cookieEnabled);
    })
    .AddJwtBearer("Bearer", options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = builder.Configuration["Auth:Issuer"] ?? "poruch-core-api",
            ValidateAudience = true,
            ValidAudience = builder.Configuration["Auth:Audience"] ?? "poruch-realtime",
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidAlgorithms = [SecurityAlgorithms.RsaSha256],
            NameClaimType = ClaimTypes.NameIdentifier
        };
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                if (RealtimeAuthSelector.CanReadQueryToken(context.Request.Path) &&
                    !context.Request.Headers.ContainsKey("Authorization"))
                {
                    context.Token = context.Request.Query["access_token"];
                }

                return Task.CompletedTask;
            },
            OnTokenValidated = context =>
            {
                var authorization = context.Request.Headers["Authorization"].ToString();
                if (authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                {
                    context.Properties.StoreTokens([
                        new AuthenticationToken { Name = "access_token", Value = authorization[7..].Trim() }
                    ]);
                }
                else if (RealtimeAuthSelector.CanReadQueryToken(context.Request.Path))
                {
                    context.Properties.StoreTokens([
                        new AuthenticationToken
                        {
                            Name = "access_token",
                            Value = context.Request.Query["access_token"].ToString()
                        }
                    ]);
                }

                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddOptions<JwtBearerOptions>("Bearer")
    .Configure<JwksKeyStore>((options, keyStore) =>
    {
        options.TokenValidationParameters.IssuerSigningKeyResolver = (_, _, keyId, _) =>
            keyStore.GetSigningKeys(keyId);
    });

if (cookieEnabled)
{
    authentication.AddCookie("Identity.Application", options =>
    {
        options.Cookie.Name = "poruch.session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.None;
        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = context =>
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });
}

builder.Services.AddAuthorization();
builder.Services.AddSignalR(options =>
    {
        options.MaximumReceiveMessageSize = 16 * 1024;
    })
    .AddStackExchangeRedis(redis, options =>
    {
        options.Configuration.ChannelPrefix = RedisChannel.Literal("poruch-realtime");
    });

var app = builder.Build();
app.Lifetime.ApplicationStopped.Register(redisConnection.Dispose);

if (builder.Configuration.GetValue("Database:ApplyMigrations", true))
{
    await using var scope = app.Services.CreateAsyncScope();
    var database = scope.ServiceProvider.GetRequiredService<RealtimeDbContext>();
    await database.Database.MigrateAsync();
}

app.UseMiddleware<HubOriginMiddleware>();
app.UseCors("web");
app.UseAuthentication();
app.UseAuthorization();
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false
});
app.MapHealthChecks("/health/ready");
app.MapHub<EventsHub>("/hubs/events", options => options.CloseOnAuthenticationExpiration = true)
    .RequireAuthorization();
app.MapGet("/hubs/events/{eventId:guid}/messages", async (
    Guid eventId,
    DateTimeOffset? before,
    int? take,
    ClaimsPrincipal user,
    HttpContext httpContext,
    ICoreMembershipClient membership,
    RealtimeDbContext database,
    CancellationToken cancellationToken) =>
{
    var userId = user.FindFirstValue("sub") ?? user.FindFirstValue(ClaimTypes.NameIdentifier);
    var bearer = await httpContext.GetTokenAsync(RealtimeAuthSelector.Scheme, "access_token");

    if (string.IsNullOrWhiteSpace(userId) || string.IsNullOrWhiteSpace(bearer))
    {
        return Results.Unauthorized();
    }

    if (!await membership.IsMemberAsync(eventId, userId, bearer, cancellationToken))
    {
        return Results.Forbid();
    }

    var pageSize = Math.Clamp(take ?? 50, 1, 100);
    var messages = await database.Messages.AsNoTracking()
        .Where(message => message.EventId == eventId && (before == null || message.CreatedAt < before))
        .OrderByDescending(message => message.CreatedAt)
        .ThenByDescending(message => message.Id)
        .Take(pageSize)
        .Select(message => new ChatMessageView(
            message.Id,
            message.EventId,
            message.SenderId,
            message.ClientMessageId,
            message.Content,
            message.CreatedAt))
        .ToListAsync(cancellationToken);

    messages.Reverse();
    return Results.Ok(messages);
}).RequireAuthorization();

await app.RunAsync();

public partial class Program;
