using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Testcontainers.PostgreSql;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Security;

namespace Poruch.CoreApi.Tests;

public sealed class CoreApiFlowTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;
    private readonly string dataProtectionKeysPath = Path.Combine(Path.GetTempPath(), "poruch-tests", Guid.NewGuid().ToString("N"));

    public CoreApiFlowTests(PostgresFixture fixture)
    {
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", fixture.ConnectionString);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.ConfigureLogging(logging => logging.AddConsole().SetMinimumLevel(LogLevel.Debug));
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token",
                    ["DataProtection:KeysPath"] = dataProtectionKeysPath
                }));
        });
    }

    [Fact]
    public async Task AuthResponsesUseCookieSessionAndRealtimeTokenSurvivesApiRestart()
    {
        var email = $"session-{Guid.NewGuid():N}@example.test";
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrfToken = await GetCsrfToken(client);

        using var registerResponse = await PostJson(client, "/api/v1/auth/register", new
        {
            email,
            password = "MvpPassword2026",
            displayName = "Session test"
        }, csrfToken);
        Assert.Equal(HttpStatusCode.Created, registerResponse.StatusCode);
        await AssertAuthResponseHasNoJwt(registerResponse);
        var cookieHeader = Assert.Single(registerResponse.Headers.GetValues("Set-Cookie"), value =>
            value.StartsWith("poruch.session=", StringComparison.Ordinal));
        Assert.Contains("httponly", cookieHeader, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=lax", cookieHeader, StringComparison.OrdinalIgnoreCase);
        var sessionCookie = registerResponse.Headers.GetValues("Set-Cookie")
            .Select(value => value.Split(';', 2)[0])
            .Single(value => value.StartsWith("poruch.session=", StringComparison.Ordinal));

        csrfToken = await GetCsrfToken(client);
        using var loginResponse = await PostJson(client, "/api/v1/auth/login", new
        {
            email,
            password = "MvpPassword2026"
        }, csrfToken);
        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);
        await AssertAuthResponseHasNoJwt(loginResponse);

        csrfToken = await GetCsrfToken(client);
        using var realtimeResponse = await PostJson(client, "/api/v1/auth/realtime-token", new { }, csrfToken);
        Assert.Equal(HttpStatusCode.OK, realtimeResponse.StatusCode);
        using var realtimeJson = JsonDocument.Parse(await realtimeResponse.Content.ReadAsStringAsync());
        Assert.False(string.IsNullOrWhiteSpace(realtimeJson.RootElement.GetProperty("accessToken").GetString()));
        Assert.True(realtimeJson.RootElement.TryGetProperty("expiresAt", out _));

        using var restartedFactory = factory.WithWebHostBuilder(_ => { });
        using var restartedClient = restartedFactory.CreateClient();
        restartedClient.DefaultRequestHeaders.Add("Cookie", sessionCookie);
        using var sessionResponse = await restartedClient.GetAsync("/api/v1/me");
        Assert.Equal(HttpStatusCode.OK, sessionResponse.StatusCode);
    }

    public void Dispose()
    {
        factory.Dispose();
        if (Directory.Exists(dataProtectionKeysPath)) Directory.Delete(dataProtectionKeysPath, recursive: true);
    }

    [Fact]
    public async Task PrivateEventRequiresApprovedParticipationAndOrganizerCanModerate()
    {
        using var organizer = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using var participant = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

        var organizerToken = await GetCsrfToken(organizer);
        var participantToken = await GetCsrfToken(participant);
        using var invalidRegistration = await PostJson(organizer, "/api/v1/auth/register", new
        {
            email = "invalid-email",
            password = "short",
            displayName = "A"
        }, organizerToken);
        Assert.Equal(HttpStatusCode.BadRequest, invalidRegistration.StatusCode);

        var accessToken = await Register(organizer, organizerToken, $"organizer-{Guid.NewGuid():N}@example.test");
        var participantAccessToken = await Register(participant, participantToken, $"participant-{Guid.NewGuid():N}@example.test");
        organizerToken = await GetCsrfToken(organizer);
        participantToken = await GetCsrfToken(participant);

        using var eventResponse = await PostJson(organizer, "/api/v1/events", new
        {
            title = "Private gathering",
            description = "Members only event",
            category = "social",
            startsAt = DateTimeOffset.UtcNow.AddDays(2),
            endsAt = DateTimeOffset.UtcNow.AddDays(2).AddHours(2),
            visibility = "Private",
            capacity = 10,
            latitude = 50.45,
            longitude = 30.52
        }, organizerToken);

        Assert.True(eventResponse.StatusCode == HttpStatusCode.Created,
            $"Event creation failed: {eventResponse.StatusCode} {await eventResponse.Content.ReadAsStringAsync()}");
        using var eventJson = JsonDocument.Parse(await eventResponse.Content.ReadAsStringAsync());
        var eventId = eventJson.RootElement.GetProperty("id").GetGuid();

        using var hiddenResponse = await participant.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.NotFound, hiddenResponse.StatusCode);

        using var requestResponse = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { }, participantToken);
        Assert.Equal(HttpStatusCode.Created, requestResponse.StatusCode);
        using var requestJson = JsonDocument.Parse(await requestResponse.Content.ReadAsStringAsync());
        var requestId = requestJson.RootElement.GetProperty("id").GetGuid();

        using var moderationResponse = await PatchJson(organizer,
            $"/api/v1/participation-requests/{requestId}", new { status = "Approved" }, organizerToken);
        Assert.Equal(HttpStatusCode.OK, moderationResponse.StatusCode);

        using var visibleResponse = await participant.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.OK, visibleResponse.StatusCode);

        using var bearerClient = factory.CreateClient();
        bearerClient.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);
        using var authResponse = await bearerClient.GetAsync("/api/v1/me");
        Assert.Equal(HttpStatusCode.OK, authResponse.StatusCode);

        using var jwksResponse = await organizer.GetAsync("/api/v1/.well-known/jwks.json");
        Assert.Equal(HttpStatusCode.OK, jwksResponse.StatusCode);
        using var jwks = JsonDocument.Parse(await jwksResponse.Content.ReadAsStringAsync());
        var publicKey = jwks.RootElement.GetProperty("keys")[0];
        Assert.Equal("RSA", publicKey.GetProperty("kty").GetString());
        Assert.Equal("RS256", publicKey.GetProperty("alg").GetString());

        var tokenHandler = new JsonWebTokenHandler();
        var validatedToken = await tokenHandler.ValidateTokenAsync(accessToken, new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = "poruch-core-api",
            ValidateAudience = true,
            ValidAudience = "poruch-realtime",
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new JsonWebKeySet(jwks.RootElement.GetRawText()).GetSigningKeys().Single(),
            ValidateLifetime = true
        });
        Assert.True(validatedToken.IsValid, validatedToken.Exception?.ToString());
        Assert.Equal("RS256", Assert.IsType<JsonWebToken>(validatedToken.SecurityToken).Alg);

        using var membershipRequest = new HttpRequestMessage(HttpMethod.Post,
            $"/api/v1/internal/authorization/events/{eventId}/chat");
        membershipRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", participantAccessToken);
        membershipRequest.Headers.Add("X-Service-Token", "test-service-token");
        using var membershipResponse = await organizer.SendAsync(membershipRequest);
        Assert.Equal(HttpStatusCode.OK, membershipResponse.StatusCode);
        using var membershipJson = JsonDocument.Parse(await membershipResponse.Content.ReadAsStringAsync());
        Assert.True(membershipJson.RootElement.GetProperty("allowed").GetBoolean());
    }

    [Fact]
    public async Task BootstrapAdminDoesNotPromoteAnExistingAccount()
    {
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrfToken = await GetCsrfToken(client);
        var email = $"existing-{Guid.NewGuid():N}@example.test";
        await Register(client, csrfToken, email);

        using var scope = factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var existingUser = await users.FindByEmailAsync(email);
        Assert.NotNull(existingUser);

        var initializer = scope.ServiceProvider.GetRequiredService<BootstrapAdminInitializer>();
        await initializer.InitializeAsync(email, "BootstrapPassword2026");

        Assert.DoesNotContain("admin", await users.GetRolesAsync(existingUser));
    }

    [Fact]
    public async Task BootstrapAdminCreatesAndElevatesOnlyItsNewAccount()
    {
        using var client = factory.CreateClient();
        using var scope = factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var email = $"bootstrap-{Guid.NewGuid():N}@example.test";

        var initializer = scope.ServiceProvider.GetRequiredService<BootstrapAdminInitializer>();
        await initializer.InitializeAsync(email, "BootstrapPassword2026");
        await initializer.InitializeAsync(email, "BootstrapPassword2026");

        var createdUser = await users.FindByEmailAsync(email);
        Assert.NotNull(createdUser);
        Assert.Contains("admin", await users.GetRolesAsync(createdUser));
    }

    [Fact]
    public async Task ConcurrentApprovalsDoNotExceedEventCapacity()
    {
        using var organizer = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var organizerToken = await GetCsrfToken(organizer);
        await Register(organizer, organizerToken, $"capacity-owner-{Guid.NewGuid():N}@example.test");
        organizerToken = await GetCsrfToken(organizer);

        using var eventResponse = await PostJson(organizer, "/api/v1/events", new
        {
            title = "Limited capacity event",
            description = "Only one participant can join",
            category = "social",
            startsAt = DateTimeOffset.UtcNow.AddDays(2),
            endsAt = DateTimeOffset.UtcNow.AddDays(2).AddHours(2),
            visibility = "Public",
            capacity = 1,
            latitude = 50.45,
            longitude = 30.52
        }, organizerToken);
        Assert.True(eventResponse.StatusCode == HttpStatusCode.Created,
            $"Event creation failed: {eventResponse.StatusCode} {await eventResponse.Content.ReadAsStringAsync()}");
        using var eventJson = JsonDocument.Parse(await eventResponse.Content.ReadAsStringAsync());
        var eventId = eventJson.RootElement.GetProperty("id").GetGuid();

        var requestIds = new List<Guid>();
        for (var index = 0; index < 6; index++)
        {
            using var participant = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
            var participantToken = await GetCsrfToken(participant);
            await Register(participant, participantToken, $"capacity-user-{Guid.NewGuid():N}@example.test");
            participantToken = await GetCsrfToken(participant);
            using var requestResponse = await PostJson(participant,
                $"/api/v1/events/{eventId}/participation-requests", new { }, participantToken);
            Assert.Equal(HttpStatusCode.Created, requestResponse.StatusCode);
            using var requestJson = JsonDocument.Parse(await requestResponse.Content.ReadAsStringAsync());
            requestIds.Add(requestJson.RootElement.GetProperty("id").GetGuid());
        }

        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var moderationTasks = requestIds.Select(async requestId =>
        {
            await start.Task;
            return await PatchJson(organizer,
                $"/api/v1/participation-requests/{requestId}", new { status = "Approved" }, organizerToken);
        }).ToArray();
        start.SetResult();
        var moderationResponses = await Task.WhenAll(moderationTasks);

        try
        {
            Assert.Single(moderationResponses, response => response.StatusCode == HttpStatusCode.OK);
            Assert.Equal(requestIds.Count - 1,
                moderationResponses.Count(response => response.StatusCode == HttpStatusCode.Conflict));
        }
        finally
        {
            foreach (var response in moderationResponses) response.Dispose();
        }
    }

    [Fact]
    public async Task ApprovalIsRejectedWhenEventIsCancelledWhileWaitingForLock()
    {
        using var organizer = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using var participant = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var organizerToken = await GetCsrfToken(organizer);
        var participantToken = await GetCsrfToken(participant);
        await Register(organizer, organizerToken, $"cancel-owner-{Guid.NewGuid():N}@example.test");
        await Register(participant, participantToken, $"cancel-user-{Guid.NewGuid():N}@example.test");
        organizerToken = await GetCsrfToken(organizer);
        participantToken = await GetCsrfToken(participant);

        using var eventResponse = await PostJson(organizer, "/api/v1/events", new
        {
            title = "Event cancelled during moderation",
            description = "The event is cancelled while approval waits",
            category = "social",
            startsAt = DateTimeOffset.UtcNow.AddDays(2),
            endsAt = DateTimeOffset.UtcNow.AddDays(2).AddHours(2),
            visibility = "Public",
            capacity = 5,
            latitude = 50.45,
            longitude = 30.52
        }, organizerToken);
        Assert.Equal(HttpStatusCode.Created, eventResponse.StatusCode);
        using var eventJson = JsonDocument.Parse(await eventResponse.Content.ReadAsStringAsync());
        var eventId = eventJson.RootElement.GetProperty("id").GetGuid();

        using var requestResponse = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { }, participantToken);
        Assert.Equal(HttpStatusCode.Created, requestResponse.StatusCode);
        using var requestJson = JsonDocument.Parse(await requestResponse.Content.ReadAsStringAsync());
        var requestId = requestJson.RootElement.GetProperty("id").GetGuid();

        using var lockScope = factory.Services.CreateScope();
        var lockDb = lockScope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await lockDb.Database.BeginTransactionAsync();
        var lockedEvent = await lockDb.Events
            .FromSqlInterpolated($"SELECT * FROM events WHERE \"Id\" = {eventId} FOR UPDATE")
            .SingleAsync();

        var moderationTask = PatchJson(organizer,
            $"/api/v1/participation-requests/{requestId}", new { status = "Approved" }, organizerToken);

        try
        {
            await WaitForModerationLockWait(eventId);
            lockedEvent.Status = EventStatus.Cancelled;
            await lockDb.SaveChangesAsync();
            await transaction.CommitAsync();
        }
        catch
        {
            await transaction.RollbackAsync();
            using var ignoredResponse = await moderationTask;
            throw;
        }

        using var moderationResponse = await moderationTask;
        Assert.Equal(HttpStatusCode.Conflict, moderationResponse.StatusCode);
    }

    [Theory]
    [InlineData(true, "203.0.113.9")]
    [InlineData(false, "192.0.2.11")]
    public async Task ForwardedClientAddressIsAcceptedOnlyFromTrustedProxy(bool trusted, string expectedAddress)
    {
        var proxyAddress = IPAddress.Parse("192.0.2.10");
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = trusted ? proxyAddress : IPAddress.Parse("192.0.2.11");
        context.Request.Headers["X-Forwarded-For"] = "203.0.113.9";

        var options = new ForwardedHeadersOptions
        {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor,
            ForwardLimit = 1
        };
        options.KnownProxies.Clear();
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Add(proxyAddress);

        var middleware = new ForwardedHeadersMiddleware(
            _ => Task.CompletedTask,
            NullLoggerFactory.Instance,
            Options.Create(options));
        await middleware.Invoke(context);

        Assert.Equal(IPAddress.Parse(expectedAddress), context.Connection.RemoteIpAddress);
    }

    private static async Task<string> GetCsrfToken(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private async Task WaitForModerationLockWait(Guid eventId)
    {
        using var probeScope = factory.Services.CreateScope();
        var probeDb = probeScope.ServiceProvider.GetRequiredService<AppDbContext>();
        await probeDb.Database.OpenConnectionAsync();
        var connection = probeDb.Database.GetDbConnection();
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%FROM events WHERE%FOR UPDATE%')";

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (!timeout.IsCancellationRequested)
        {
            if (await command.ExecuteScalarAsync(timeout.Token) is true) return;
            await Task.Delay(TimeSpan.FromMilliseconds(20), timeout.Token);
        }

        throw new TimeoutException($"Approval did not wait for the event row lock: {eventId}");
    }

    private static async Task<string> Register(HttpClient client, string csrfToken, string email)
    {
        using var response = await PostJson(client, "/api/v1/auth/register", new
        {
            email,
            password = "MvpPassword2026",
            displayName = "Test user"
        }, csrfToken);
        Assert.True(response.StatusCode == HttpStatusCode.Created,
            $"Registration failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.False(json.RootElement.TryGetProperty("accessToken", out _));
        csrfToken = await GetCsrfToken(client);
        using var tokenResponse = await PostJson(client, "/api/v1/auth/realtime-token", new { }, csrfToken);
        tokenResponse.EnsureSuccessStatusCode();
        using var tokenJson = JsonDocument.Parse(await tokenResponse.Content.ReadAsStringAsync());
        return tokenJson.RootElement.GetProperty("accessToken").GetString()!;
    }

    private static async Task AssertAuthResponseHasNoJwt(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.True(json.RootElement.TryGetProperty("user", out _));
        Assert.False(json.RootElement.TryGetProperty("accessToken", out _));
        Assert.False(json.RootElement.TryGetProperty("expiresAt", out _));
    }

    private static async Task<HttpResponseMessage> PostJson(HttpClient client, string path, object body, string token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> PatchJson(HttpClient client, string path, object body, string token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Patch, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }
}

public sealed class PostgresFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer container = new PostgreSqlBuilder("postgres:16-alpine")
        .WithDatabase("poruch_test")
        .WithUsername("poruch_test")
        .WithPassword("poruch_test_password")
        .Build();

    public string ConnectionString => container.GetConnectionString();

    public Task InitializeAsync() => container.StartAsync();

    public Task DisposeAsync() => container.DisposeAsync().AsTask();
}
