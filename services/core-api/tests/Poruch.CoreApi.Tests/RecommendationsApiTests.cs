using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Poruch.CoreApi.Tests;

public sealed class RecommendationsApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public RecommendationsApiTests(PostgresFixture fixture)
    {
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", fixture.ConnectionString);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token",
                    ["AI_SERVICE_URL"] = "",
                    ["AI_SERVICE_TOKEN"] = ""
                })));
    }

    [Fact]
    public async Task FeedbackIsPrivateAndChangesOnlyTheCurrentUsersNextRecommendations()
    {
        using var organizer = CreateClient();
        using var firstUser = CreateClient();
        using var secondUser = CreateClient();
        await Register(organizer, "recommendation-owner");
        await Register(firstUser, "recommendation-first");
        await Register(secondUser, "recommendation-second");
        using var profile = await PatchJson(firstUser, "/api/v1/me/profile", new
        {
            displayName = "Recommendation test",
            interests = new[] { "music" },
            showInterestsOnProfile = false
        }, await Csrf(firstUser));
        Assert.Equal(HttpStatusCode.OK, profile.StatusCode);
        var start = DateTimeOffset.UtcNow.AddDays(3);
        var firstEvent = await CreateEvent(organizer, "Music event A", "Public", start);
        var secondEvent = await CreateEvent(organizer, "Music event B", "Public", start);

        using var noCsrf = await PutFeedback(firstUser, secondEvent, "Interested", null);
        Assert.Equal(HttpStatusCode.BadRequest, noCsrf.StatusCode);
        using var invalid = await PutFeedback(firstUser, secondEvent, "Maybe", await Csrf(firstUser));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        var csrf = await Csrf(firstUser);
        using var firstSave = await PutFeedback(firstUser, secondEvent, "Interested", csrf);
        using var repeatedSave = await PutFeedback(firstUser, secondEvent, "Interested", csrf);
        Assert.Equal(HttpStatusCode.NoContent, firstSave.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, repeatedSave.StatusCode);

        var firstItems = await Recommendations(firstUser, "?latitude=50.45&longitude=30.52");
        Assert.Equal(secondEvent, firstItems[0].GetProperty("event").GetProperty("id").GetGuid());
        Assert.Equal("Interested", firstItems[0].GetProperty("feedback").GetString());
        Assert.False(firstItems[0].TryGetProperty("score", out _));
        Assert.False(firstItems[0].TryGetProperty("reason", out _));
        var reasons = firstItems[0].GetProperty("reasons").EnumerateArray()
            .Select(item => item.GetProperty("code").GetString()).ToArray();
        Assert.Contains("category_match", reasons);
        Assert.Contains("starts_within_week", reasons);
        Assert.Contains("distance_km", reasons);
        Assert.Equal(0, firstItems[0].GetProperty("reasons").EnumerateArray()
            .Single(item => item.GetProperty("code").GetString() == "distance_km")
            .GetProperty("value").GetDouble());

        var secondItems = await Recommendations(secondUser);
        var secondEventForOtherUser = Assert.Single(secondItems, item =>
            item.GetProperty("event").GetProperty("id").GetGuid() == secondEvent);
        Assert.Equal(JsonValueKind.Null, secondEventForOtherUser.GetProperty("feedback").ValueKind);

        using var negativeSave = await PutFeedback(firstUser, secondEvent, "NotInterested", await Csrf(firstUser));
        Assert.Equal(HttpStatusCode.NoContent, negativeSave.StatusCode);
        Assert.DoesNotContain(await Recommendations(firstUser), item =>
            item.GetProperty("event").GetProperty("id").GetGuid() == secondEvent);
        Assert.Contains(await Recommendations(secondUser), item =>
            item.GetProperty("event").GetProperty("id").GetGuid() == secondEvent);

        using var clear = await DeleteFeedback(firstUser, secondEvent, await Csrf(firstUser));
        Assert.Equal(HttpStatusCode.NoContent, clear.StatusCode);
        Assert.Contains(await Recommendations(firstUser), item =>
            item.GetProperty("event").GetProperty("id").GetGuid() == secondEvent);

        using var organizerCannotReact = await PutFeedback(organizer, secondEvent, "Interested", await Csrf(organizer));
        Assert.Equal(HttpStatusCode.NotFound, organizerCannotReact.StatusCode);
        Assert.DoesNotContain(await Recommendations(organizer), item =>
            item.GetProperty("event").GetProperty("id").GetGuid() == firstEvent ||
            item.GetProperty("event").GetProperty("id").GetGuid() == secondEvent);
    }

    [Fact]
    public async Task PrivateEventFeedbackRequiresApprovedParticipation()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "private-recommendation-owner");
        await Register(participant, "private-recommendation-participant");
        var eventId = await CreateEvent(organizer, "Private recommendation event", "Private", DateTimeOffset.UtcNow.AddDays(2));

        using var hidden = await PutFeedback(participant, eventId, "Interested", await Csrf(participant));
        Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);

        using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/events/{eventId}/participation-requests");
        request.Headers.Add("X-CSRF-TOKEN", await Csrf(participant));
        using var requestResponse = await participant.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, requestResponse.StatusCode);
        using var requestJson = JsonDocument.Parse(await requestResponse.Content.ReadAsStringAsync());
        var requestId = requestJson.RootElement.GetProperty("id").GetGuid();
        using var approve = new HttpRequestMessage(HttpMethod.Patch, $"/api/v1/participation-requests/{requestId}")
        {
            Content = JsonContent.Create(new { status = "Approved" })
        };
        approve.Headers.Add("X-CSRF-TOKEN", await Csrf(organizer));
        using var approved = await organizer.SendAsync(approve);
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);

        using var allowed = await PutFeedback(participant, eventId, "Interested", await Csrf(participant));
        Assert.Equal(HttpStatusCode.NoContent, allowed.StatusCode);
        var recommendations = await Recommendations(participant);
        Assert.Contains(recommendations, item => item.GetProperty("event").GetProperty("id").GetGuid() == eventId);
    }

    public void Dispose() => factory.Dispose();

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        using var response = await PostJson(client, "/api/v1/auth/register", new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Recommendation test"
        }, await Csrf(client));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateEvent(HttpClient client, string title, string visibility, DateTimeOffset startsAt)
    {
        using var response = await PostJson(client, "/api/v1/events", new
        {
            title,
            description = "Recommendation integration test",
            category = "music",
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility,
            capacity = 10,
            latitude = 50.45,
            longitude = 30.52,
            venue = "Test venue"
        }, await Csrf(client));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<JsonElement[]> Recommendations(HttpClient client, string query = "")
    {
        using var response = await client.GetAsync($"/api/v1/recommendations{query}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.EnumerateArray().Select(item => item.Clone()).ToArray();
    }

    private static async Task<HttpResponseMessage> PutFeedback(HttpClient client, Guid eventId, string feedback, string? csrf)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, $"/api/v1/recommendations/{eventId}/feedback")
        {
            Content = JsonContent.Create(new { feedback })
        };
        if (csrf is not null) request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> DeleteFeedback(HttpClient client, Guid eventId, string csrf)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, $"/api/v1/recommendations/{eventId}/feedback");
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static async Task<string> Csrf(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static async Task<HttpResponseMessage> PostJson(HttpClient client, string path, object body, string csrf)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> PatchJson(HttpClient client, string path, object body, string csrf)
    {
        using var request = new HttpRequestMessage(HttpMethod.Patch, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }
}
