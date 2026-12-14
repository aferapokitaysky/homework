using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Tests;

public sealed class ModerationAuditApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;
    private readonly string dataProtectionKeysPath = Path.Combine(Path.GetTempPath(), "poruch-tests", Guid.NewGuid().ToString("N"));

    public ModerationAuditApiTests(PostgresFixture fixture)
    {
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", fixture.ConnectionString);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token",
                    ["DataProtection:KeysPath"] = dataProtectionKeysPath
                })));
    }

    [Fact]
    public async Task ModerationWritesOneMinimalAuditAndRepeatDoesNotWriteAnother()
    {
        using var reporter = CreateClient();
        using var moderator = CreateClient();
        var reporterId = await Register(reporter, "audit-reporter");
        var moderatorId = await RegisterModerator(moderator, "audit-moderator");
        var reportId = await CreateReport(reporter, reporterId);

        using var decision = await Patch(moderator, $"/api/v1/admin/reports/{reportId}",
            new { status = "Resolved", resolution = "Reviewed the reported event." });
        Assert.Equal(HttpStatusCode.OK, decision.StatusCode);

        using var duplicate = await Patch(moderator, $"/api/v1/admin/reports/{reportId}",
            new { status = "Dismissed", resolution = "A different resolution." });
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);

        using var history = await moderator.GetAsync($"/api/v1/admin/reports/{reportId}/history");
        Assert.Equal(HttpStatusCode.OK, history.StatusCode);
        using var json = JsonDocument.Parse(await history.Content.ReadAsStringAsync());
        var root = json.RootElement;
        Assert.Equal(1, root.GetProperty("total").GetInt32());
        var item = Assert.Single(root.GetProperty("items").EnumerateArray());
        Assert.Equal(reportId, item.GetProperty("reportId").GetGuid());
        Assert.Equal(moderatorId, item.GetProperty("actorId").GetGuid());
        Assert.Equal("Open", item.GetProperty("oldStatus").GetString());
        Assert.Equal("Resolved", item.GetProperty("newStatus").GetString());
        Assert.True(item.GetProperty("createdAt").GetDateTimeOffset() <= DateTimeOffset.UtcNow);
        Assert.DoesNotContain("resolution", item.EnumerateObject().Select(property => property.Name));
        Assert.DoesNotContain("reason", item.EnumerateObject().Select(property => property.Name));
    }

    [Fact]
    public async Task HistoryRequiresModeratorOrAdminAndValidPagination()
    {
        using var reporter = CreateClient();
        using var ordinaryUser = CreateClient();
        using var moderator = CreateClient();
        var reporterId = await Register(reporter, "history-reporter");
        await Register(ordinaryUser, "history-user");
        await RegisterModerator(moderator, "history-moderator");
        var reportId = await CreateReport(reporter, reporterId);

        using var anonymous = factory.CreateClient();
        using var anonymousResponse = await anonymous.GetAsync($"/api/v1/admin/reports/{reportId}/history");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        using var forbidden = await ordinaryUser.GetAsync($"/api/v1/admin/reports/{reportId}/history");
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var tooLarge = await moderator.GetAsync($"/api/v1/admin/reports/{reportId}/history?pageSize=51");
        Assert.Equal(HttpStatusCode.BadRequest, tooLarge.StatusCode);
        using var invalidPage = await moderator.GetAsync($"/api/v1/admin/reports/{reportId}/history?page=0");
        Assert.Equal(HttpStatusCode.BadRequest, invalidPage.StatusCode);
        using var missingReport = await moderator.GetAsync($"/api/v1/admin/reports/{Guid.NewGuid()}/history");
        Assert.Equal(HttpStatusCode.NotFound, missingReport.StatusCode);
    }

    [Fact]
    public async Task ConcurrentModeratorsProduceOneDecisionAndOneAuditEntry()
    {
        using var reporter = CreateClient();
        using var firstModerator = CreateClient();
        using var secondModerator = CreateClient();
        var reporterId = await Register(reporter, "race-reporter");
        var firstActorId = await RegisterModerator(firstModerator, "race-moderator-one");
        var secondActorId = await RegisterModerator(secondModerator, "race-moderator-two");
        var reportId = await CreateReport(reporter, reporterId);
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        var firstTask = DecideAfterStart(firstModerator, "Resolved", start.Task, reportId);
        var secondTask = DecideAfterStart(secondModerator, "Dismissed", start.Task, reportId);
        start.SetResult();
        var responses = await Task.WhenAll(firstTask, secondTask);

        try
        {
            Assert.Single(responses, response => response.StatusCode == HttpStatusCode.OK);
            Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Conflict);
        }
        finally
        {
            foreach (var response in responses) response.Dispose();
        }

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var report = await db.Reports.AsNoTracking().SingleAsync(item => item.Id == reportId);
        var audit = await db.ModerationDecisionAudits.AsNoTracking().SingleAsync(item => item.ReportId == reportId);
        Assert.Equal(ReportStatus.Open, audit.OldStatus);
        Assert.Equal(report.Status, audit.NewStatus);
        Assert.Contains(audit.ActorId, new[] { firstActorId, secondActorId });
    }

    [Fact]
    public async Task DatabaseRejectsAuditUpdatesDeletesAndTruncation()
    {
        using var reporter = CreateClient();
        using var moderator = CreateClient();
        var reporterId = await Register(reporter, "immutable-reporter");
        await RegisterModerator(moderator, "immutable-moderator");
        var reportId = await CreateReport(reporter, reporterId);
        using var decision = await Patch(moderator, $"/api/v1/admin/reports/{reportId}",
            new { status = "Dismissed", resolution = "Reviewed and dismissed." });
        Assert.Equal(HttpStatusCode.OK, decision.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var auditId = await db.ModerationDecisionAudits.Where(item => item.ReportId == reportId)
            .Select(item => item.Id).SingleAsync();
        await Assert.ThrowsAsync<PostgresException>(() => db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE moderation_decision_audits SET \"NewStatus\" = 1 WHERE \"Id\" = {auditId}"));
        await Assert.ThrowsAsync<PostgresException>(() => db.Database.ExecuteSqlInterpolatedAsync(
            $"DELETE FROM moderation_decision_audits WHERE \"Id\" = {auditId}"));
        await Assert.ThrowsAsync<PostgresException>(() => db.Database.ExecuteSqlRawAsync(
            "TRUNCATE TABLE moderation_decision_audits"));
        Assert.Equal(1, await db.ModerationDecisionAudits.CountAsync(item => item.ReportId == reportId));
    }

    [Fact]
    public async Task DatabaseRejectsAuditForUnknownReport()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var auditId = Guid.NewGuid();
        var missingReportId = Guid.NewGuid();
        await Assert.ThrowsAsync<PostgresException>(() => db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO moderation_decision_audits ("Id", "ReportId", "ActorId", "OldStatus", "NewStatus", "CreatedAt")
            VALUES ({auditId}, {missingReportId}, {Guid.NewGuid()}, 0, 1, {DateTimeOffset.UtcNow})
            """));
    }

    public void Dispose()
    {
        factory.Dispose();
        if (Directory.Exists(dataProtectionKeysPath)) Directory.Delete(dataProtectionKeysPath, recursive: true);
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        var csrf = await Csrf(client);
        using var response = await Post(client, "/api/v1/auth/register", new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Moderation test"
        }, csrf);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private async Task<Guid> RegisterModerator(HttpClient client, string prefix)
    {
        var userId = await Register(client, prefix);
        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = await users.FindByIdAsync(userId.ToString());
        Assert.NotNull(user);
        var result = await users.AddToRoleAsync(user!, "moderator");
        Assert.True(result.Succeeded);
        await Login(client, user!.Email!);
        return userId;
    }

    private static async Task<Guid> CreateReport(HttpClient client, Guid reporterId)
    {
        using var response = await Post(client, "/api/v1/reports", new
        {
            targetType = "Profile",
            targetId = reporterId,
            reason = "Review this test profile."
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<HttpResponseMessage> DecideAfterStart(
        HttpClient client, string status, Task start, Guid reportId)
    {
        await start;
        return await Patch(client, $"/api/v1/admin/reports/{reportId}", new
        {
            status,
            resolution = $"Decision by {status}."
        });
    }

    private static async Task<string> Csrf(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static async Task Login(HttpClient client, string email)
    {
        using var logout = await Post(client, "/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using var response = await Post(client, "/api/v1/auth/login", new
        {
            email,
            password = "MvpPassword2026"
        });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<HttpResponseMessage> Post(HttpClient client, string path, object body, string? csrf = null)
    {
        csrf ??= await Csrf(client);
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> Patch(HttpClient client, string path, object body)
    {
        var csrf = await Csrf(client);
        using var request = new HttpRequestMessage(HttpMethod.Patch, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }
}
