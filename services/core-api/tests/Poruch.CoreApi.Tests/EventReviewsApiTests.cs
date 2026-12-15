using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Services;

namespace Poruch.CoreApi.Tests;

public sealed class EventReviewsApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;
    private readonly HttpClient anonymous;

    public EventReviewsApiTests(PostgresFixture fixture)
    {
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", fixture.ConnectionString);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token"
                })));
        anonymous = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
    }

    [Fact]
    public async Task CompletionSnapshotsApprovedParticipantsOnceAndKeepsPendingRequestAvailable()
    {
        using var organizer = CreateClient();
        using var approved = CreateClient();
        using var pending = CreateClient();
        var organizerId = await Register(organizer, "review-completion-organizer");
        var approvedId = await Register(approved, "review-completion-approved");
        var pendingId = await Register(pending, "review-completion-pending");
        var eventId = await CreateEvent(organizer, "Completed meetup");
        await Approve(organizer, approved, eventId);
        await RequestParticipation(pending, eventId);
        await SetEventEnded(eventId);

        var processed = await ProcessDueEvents(DateTimeOffset.UtcNow);
        var repeated = await ProcessDueEvents(DateTimeOffset.UtcNow.AddMinutes(1));
        Assert.Equal(1, processed);
        Assert.Equal(0, repeated);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var eligibility = await db.EventReviewEligibilities.Where(item => item.EventId == eventId).ToListAsync();
            Assert.Equal(approvedId, Assert.Single(eligibility).UserId);
            Assert.DoesNotContain(eligibility, item => item.UserId == pendingId || item.UserId == organizerId);
            Assert.Equal(1, await db.OutboxEvents.CountAsync(item =>
                item.AggregateId == eventId && item.EventType == "event.completed"));
            var reviewRequest = await db.OutboxEvents.SingleAsync(item =>
                item.AggregateId == eventId && item.EventType == "review.requested");
            Assert.Equal(approvedId, reviewRequest.RecipientUserId);
            using var reviewPayload = JsonDocument.Parse(reviewRequest.Payload!);
            Assert.Equal(eventId, reviewPayload.RootElement.GetProperty("eventId").GetGuid());
            Assert.Equal("Completed meetup", reviewPayload.RootElement.GetProperty("title").GetString());
            Assert.True(reviewPayload.RootElement.TryGetProperty("endsAt", out _));
            Assert.Equal(3, reviewPayload.RootElement.EnumerateObject().Count());
            Assert.NotNull(await db.Events.Where(item => item.Id == eventId)
                .Select(item => item.CompletionRecordedAt).SingleAsync());
        }

        using var pendingReviews = await approved.GetAsync("/api/v1/me/reviews/pending");
        Assert.Equal(HttpStatusCode.OK, pendingReviews.StatusCode);
        using var pendingJson = JsonDocument.Parse(await pendingReviews.Content.ReadAsStringAsync());
        Assert.Equal(eventId, Assert.Single(pendingJson.RootElement.EnumerateArray()).GetProperty("eventId").GetGuid());
        using var otherPendingReviews = await pending.GetAsync("/api/v1/me/reviews/pending");
        using var otherPendingJson = JsonDocument.Parse(await otherPendingReviews.Content.ReadAsStringAsync());
        Assert.Empty(otherPendingJson.RootElement.EnumerateArray());

        using var organizerReview = await PutReview(organizer, eventId, 5, 5, "self-review");
        Assert.Equal(HttpStatusCode.Forbidden, organizerReview.StatusCode);

        var approvedRequestId = await ParticipationRequestId(eventId, approvedId);
        using var withdrawal = await Send(approved, HttpMethod.Delete,
            $"/api/v1/participation-requests/{approvedRequestId}", await Csrf(approved));
        Assert.Equal(HttpStatusCode.Conflict, withdrawal.StatusCode);
    }

    [Fact]
    public async Task PublicReviewsRequireModerationAndExposeOnlyPublicApprovedAggregates()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        using var moderator = CreateClient();
        var organizerId = await Register(organizer, "review-api-organizer");
        await Register(participant, "review-api-participant");
        await Register(moderator, "review-api-moderator");
        await AddRole(moderator, "moderator");
        var eventId = await CreateEvent(organizer, "Reviewable meetup");
        await Approve(organizer, participant, eventId);
        await SetEventEnded(eventId);
        Assert.Equal(1, await ProcessDueEvents(DateTimeOffset.UtcNow));

        using var missingCsrf = await participant.PutAsJsonAsync($"/api/v1/events/{eventId}/review", new
        {
            eventRating = 4,
            organizerRating = 5
        });
        Assert.Equal(HttpStatusCode.BadRequest, missingCsrf.StatusCode);

        using var privateReview = await PutReview(participant, eventId, 4, 5, "private note");
        Assert.Equal(HttpStatusCode.OK, privateReview.StatusCode);
        using (var json = JsonDocument.Parse(await privateReview.Content.ReadAsStringAsync()))
        {
            Assert.Equal("Private", json.RootElement.GetProperty("visibility").GetString());
            Assert.Equal("Pending", json.RootElement.GetProperty("moderationStatus").GetString());
        }

        using var emptyPublic = await GetReviews(eventId);
        using var emptyJson = JsonDocument.Parse(await emptyPublic.Content.ReadAsStringAsync());
        Assert.Equal(0, emptyJson.RootElement.GetProperty("total").GetInt32());
        Assert.Equal(0, emptyJson.RootElement.GetProperty("eventRatingCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, emptyJson.RootElement.GetProperty("eventRatingAverage").ValueKind);
        Assert.Equal(0, emptyJson.RootElement.GetProperty("organizerRatingCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, emptyJson.RootElement.GetProperty("organizerRatingAverage").ValueKind);

        using var emptyOrganizerSummary = await anonymous.GetAsync($"/api/v1/events/{eventId}");
        using var emptyOrganizerSummaryJson = JsonDocument.Parse(await emptyOrganizerSummary.Content.ReadAsStringAsync());
        Assert.Equal("Test participant", emptyOrganizerSummaryJson.RootElement
            .GetProperty("organizerDisplayName").GetString());
        Assert.Equal(JsonValueKind.Null, emptyOrganizerSummaryJson.RootElement
            .GetProperty("organizerRatingAverage").ValueKind);
        Assert.Equal(0, emptyOrganizerSummaryJson.RootElement.GetProperty("organizerRatingCount").GetInt32());

        using var participantModeratorList = await participant.GetAsync("/api/v1/admin/event-reviews");
        Assert.Equal(HttpStatusCode.Forbidden, participantModeratorList.StatusCode);
        using var privateList = await moderator.GetAsync("/api/v1/admin/event-reviews");
        using var privateListJson = JsonDocument.Parse(await privateList.Content.ReadAsStringAsync());
        Assert.Empty(privateListJson.RootElement.GetProperty("items").EnumerateArray());

        using var publicReview = await PutReview(participant, eventId, 4, 5, "A good evening", "Public");
        Assert.Equal(HttpStatusCode.OK, publicReview.StatusCode);
        Guid reviewId;
        using (var json = JsonDocument.Parse(await publicReview.Content.ReadAsStringAsync()))
            reviewId = json.RootElement.GetProperty("id").GetGuid();

        using var pendingModeration = await moderator.GetAsync("/api/v1/admin/event-reviews");
        using var moderationJson = JsonDocument.Parse(await pendingModeration.Content.ReadAsStringAsync());
        Assert.Equal(reviewId, Assert.Single(moderationJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("id").GetGuid());
        using var noAntiforgery = await Patch(moderator, $"/api/v1/admin/event-reviews/{reviewId}",
            new { status = "Approved" }, null);
        Assert.Equal(HttpStatusCode.BadRequest, noAntiforgery.StatusCode);
        using var approved = await Patch(moderator, $"/api/v1/admin/event-reviews/{reviewId}",
            new { status = "Approved" }, await Csrf(moderator));
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);

        using var visibleReviews = await GetReviews(eventId);
        using var visibleJson = JsonDocument.Parse(await visibleReviews.Content.ReadAsStringAsync());
        var visible = visibleJson.RootElement;
        Assert.Equal(1, visible.GetProperty("total").GetInt32());
        Assert.Equal(4, visible.GetProperty("eventRatingAverage").GetDouble());
        Assert.Equal(1, visible.GetProperty("eventRatingCount").GetInt32());
        Assert.Equal(5, visible.GetProperty("organizerRatingAverage").GetDouble());
        Assert.Equal(1, visible.GetProperty("organizerRatingCount").GetInt32());
        var publishedReview = Assert.Single(visible.GetProperty("items").EnumerateArray());
        Assert.Equal("A good evening", publishedReview.GetProperty("comment").GetString());
        Assert.False(publishedReview.TryGetProperty("email", out _));

        using var profile = await participant.GetAsync($"/api/v1/users/{organizerId}/profile");
        using var profileJson = JsonDocument.Parse(await profile.Content.ReadAsStringAsync());
        Assert.Equal(5, profileJson.RootElement.GetProperty("organizerRatingAverage").GetDouble());
        Assert.Equal(1, profileJson.RootElement.GetProperty("organizerRatingCount").GetInt32());

        using var publicEventDetail = await anonymous.GetAsync($"/api/v1/events/{eventId}");
        using var publicEventJson = JsonDocument.Parse(await publicEventDetail.Content.ReadAsStringAsync());
        Assert.Equal("Test participant", publicEventJson.RootElement.GetProperty("organizerDisplayName").GetString());
        Assert.Equal(5, publicEventJson.RootElement.GetProperty("organizerRatingAverage").GetDouble());
        Assert.Equal(1, publicEventJson.RootElement.GetProperty("organizerRatingCount").GetInt32());
        Assert.False(publicEventJson.RootElement.TryGetProperty("email", out _));
        Assert.False(publicEventJson.RootElement.TryGetProperty("phoneNumber", out _));
        Assert.False(publicEventJson.RootElement.TryGetProperty("interests", out _));

        using var idempotentRetry = await PutReview(participant, eventId, 4, 5, "A good evening", "Public");
        using var idempotentJson = JsonDocument.Parse(await idempotentRetry.Content.ReadAsStringAsync());
        Assert.Equal("Approved", idempotentJson.RootElement.GetProperty("moderationStatus").GetString());
        using var stillVisible = await GetReviews(eventId);
        using var stillVisibleJson = JsonDocument.Parse(await stillVisible.Content.ReadAsStringAsync());
        Assert.Equal(1, stillVisibleJson.RootElement.GetProperty("total").GetInt32());

        using var edited = await PutReview(participant, eventId, 2, 3, "edited", "Public");
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        using var nowPending = await GetReviews(eventId);
        using var nowPendingJson = JsonDocument.Parse(await nowPending.Content.ReadAsStringAsync());
        Assert.Equal(0, nowPendingJson.RootElement.GetProperty("total").GetInt32());
        Assert.Equal(JsonValueKind.Null, nowPendingJson.RootElement.GetProperty("eventRatingAverage").ValueKind);

        using var privateAgain = await PutReview(participant, eventId, 2, 3, "private again");
        Assert.Equal(HttpStatusCode.OK, privateAgain.StatusCode);
        using var privateAfterEdit = await GetReviews(eventId);
        using var privateAfterEditJson = JsonDocument.Parse(await privateAfterEdit.Content.ReadAsStringAsync());
        Assert.Equal(0, privateAfterEditJson.RootElement.GetProperty("eventRatingCount").GetInt32());
    }

    [Fact]
    public async Task ConcurrentPutRequestsCreateOneReviewAndInvalidScoresAreRejected()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "review-race-organizer");
        await Register(participant, "review-race-participant");
        var eventId = await CreateEvent(organizer, "Concurrent review meetup");
        await Approve(organizer, participant, eventId);
        await SetEventEnded(eventId);
        Assert.Equal(1, await ProcessDueEvents(DateTimeOffset.UtcNow));

        var csrf = await Csrf(participant);
        var writes = Enumerable.Range(0, 6).Select(index => PutReview(participant, eventId,
            index % 5 + 1, (index + 1) % 5 + 1, $"review-{index}", "Private", csrf));
        var responses = await Task.WhenAll(writes);
        try
        {
            Assert.All(responses, response => Assert.Equal(HttpStatusCode.OK, response.StatusCode));
        }
        finally
        {
            foreach (var response in responses) response.Dispose();
        }

        using var invalid = await PutReview(participant, eventId, 0, 6, null);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.EventReviews.CountAsync(item => item.EventId == eventId));
    }

    [Fact]
    public async Task PrivateEventDetailKeepsExistingAccessBoundaryAndOmitsOrganizerSummary()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "private-review-organizer");
        await Register(participant, "private-review-participant");
        var eventId = await CreateEvent(organizer, "Private review meetup", "Private");
        await Approve(organizer, participant, eventId);

        using var anonymousResponse = await anonymous.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.NotFound, anonymousResponse.StatusCode);

        using var participantResponse = await participant.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.OK, participantResponse.StatusCode);
        using var json = JsonDocument.Parse(await participantResponse.Content.ReadAsStringAsync());
        Assert.False(json.RootElement.TryGetProperty("organizerDisplayName", out _));
        Assert.False(json.RootElement.TryGetProperty("organizerRatingAverage", out _));
        Assert.False(json.RootElement.TryGetProperty("organizerRatingCount", out _));
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        var csrf = await Csrf(client);
        using var response = await Send(client, HttpMethod.Post, "/api/v1/auth/register", csrf, new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Test participant"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateEvent(HttpClient organizer, string title, string visibility = "Public")
    {
        var startsAt = DateTimeOffset.UtcNow.AddDays(2);
        using var response = await Send(organizer, HttpMethod.Post, "/api/v1/events", await Csrf(organizer), new
        {
            title,
            description = "Event review integration test",
            category = "gathering",
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility,
            capacity = 20,
            latitude = 50.45,
            longitude = 30.52,
            venue = "Test venue"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task Approve(HttpClient organizer, HttpClient participant, Guid eventId)
    {
        var requestId = await RequestParticipation(participant, eventId);
        using var response = await Patch(organizer, $"/api/v1/participation-requests/{requestId}",
            new { status = "Approved" }, await Csrf(organizer));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<Guid> RequestParticipation(HttpClient participant, Guid eventId)
    {
        using var response = await Send(participant, HttpMethod.Post,
            $"/api/v1/events/{eventId}/participation-requests", await Csrf(participant), new { });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private async Task<Guid> ParticipationRequestId(Guid eventId, Guid userId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.ParticipationRequests.Where(item => item.EventId == eventId && item.UserId == userId)
            .Select(item => item.Id).SingleAsync();
    }

    private async Task SetEventEnded(Guid eventId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var eventRecord = await db.Events.SingleAsync(item => item.Id == eventId);
        eventRecord.EndsAt = DateTimeOffset.UtcNow.AddMinutes(-1);
        eventRecord.StartsAt = eventRecord.EndsAt.AddHours(-2);
        await db.SaveChangesAsync();
    }

    private async Task<int> ProcessDueEvents(DateTimeOffset now)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<EventCompletionProcessor>()
            .ProcessDueEventsAsync(now, CancellationToken.None);
    }

    private async Task AddRole(HttpClient client, string role)
    {
        using var response = await client.GetAsync("/api/v1/me/profile");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var userId = json.RootElement.GetProperty("id").GetGuid();
        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = await users.FindByIdAsync(userId.ToString());
        Assert.NotNull(user);
        var result = await users.AddToRoleAsync(user!, role);
        Assert.True(result.Succeeded);

        using var logout = await Send(client, HttpMethod.Post, "/api/v1/auth/logout", await Csrf(client), new { });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using var login = await Send(client, HttpMethod.Post, "/api/v1/auth/login", await Csrf(client), new
        {
            email = user!.Email,
            password = "MvpPassword2026"
        });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    private static async Task<HttpResponseMessage> PutReview(
        HttpClient client,
        Guid eventId,
        int eventRating,
        int organizerRating,
        string? comment,
        string visibility = "Private",
        string? csrf = null)
    {
        return await Send(client, HttpMethod.Put, $"/api/v1/events/{eventId}/review", csrf ?? await Csrf(client),
            new { eventRating, organizerRating, comment, visibility });
    }

    private Task<HttpResponseMessage> GetReviews(Guid eventId) =>
        anonymous.GetAsync($"/api/v1/events/{eventId}/reviews");

    private static async Task<string> Csrf(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static async Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string path,
        string? csrf = null, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (csrf is not null) request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> Patch(HttpClient client, string path, object body, string? csrf) =>
        Send(client, HttpMethod.Patch, path, csrf, body);

    public void Dispose()
    {
        anonymous.Dispose();
        factory.Dispose();
    }
}
