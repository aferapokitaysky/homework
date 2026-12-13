using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Tests;

public sealed class EventApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public EventApiTests(PostgresFixture fixture)
    {
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", fixture.ConnectionString);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token"
                }));
        });
    }

    [Fact]
    public async Task EventResponsesIncludeVenueAttendanceAndViewerRequestStatus()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        using var secondParticipant = CreateClient();
        await Register(organizer, "event-owner");
        var participantId = await Register(participant, "event-participant");
        var secondParticipantId = await Register(secondParticipant, "event-participant-two");
        var eventId = await CreateEvent(organizer, "Concert by the river", "music", "Public", "Dnipro quay");

        using var ownerResponse = await organizer.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.OK, ownerResponse.StatusCode);
        using var ownerJson = JsonDocument.Parse(await ownerResponse.Content.ReadAsStringAsync());
        Assert.Equal("Dnipro quay", ownerJson.RootElement.GetProperty("venue").GetString());
        Assert.Equal(0, ownerJson.RootElement.GetProperty("attendeesCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, ownerJson.RootElement.GetProperty("participationStatus").ValueKind);

        using var requestResponse = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, requestResponse.StatusCode);
        await Task.Delay(25);
        using var secondRequestResponse = await PostJson(secondParticipant,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, secondRequestResponse.StatusCode);

        using var mineResponse = await participant.GetAsync("/api/v1/events?scope=mine&q=CONCERT");
        Assert.Equal(HttpStatusCode.OK, mineResponse.StatusCode);
        using var mineJson = JsonDocument.Parse(await mineResponse.Content.ReadAsStringAsync());
        var item = Assert.Single(mineJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal("Pending", item.GetProperty("participationStatus").GetString());
        Assert.Equal(0, item.GetProperty("attendeesCount").GetInt32());
        Assert.Equal("Dnipro quay", item.GetProperty("venue").GetString());

        using var requestsResponse = await organizer.GetAsync(
            $"/api/v1/events/{eventId}/participation-requests?page=1&pageSize=1");
        Assert.Equal(HttpStatusCode.OK, requestsResponse.StatusCode);
        using var requestsJson = JsonDocument.Parse(await requestsResponse.Content.ReadAsStringAsync());
        Assert.Equal(2, requestsJson.RootElement.GetProperty("total").GetInt32());
        var request = Assert.Single(requestsJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(secondParticipantId, request.GetProperty("userId").GetGuid());
        Assert.Equal("Test participant", request.GetProperty("displayName").GetString());
        Assert.Equal("Pending", request.GetProperty("status").GetString());

        using var pageTwoResponse = await organizer.GetAsync(
            $"/api/v1/events/{eventId}/participation-requests?page=2&pageSize=1");
        Assert.Equal(HttpStatusCode.OK, pageTwoResponse.StatusCode);
        using var pageTwoJson = JsonDocument.Parse(await pageTwoResponse.Content.ReadAsStringAsync());
        var participantRequest = Assert.Single(pageTwoJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(participantId, participantRequest.GetProperty("userId").GetGuid());
        var requestId = participantRequest.GetProperty("id").GetGuid();

        using var forbiddenResponse = await participant.GetAsync(
            $"/api/v1/events/{eventId}/participation-requests");
        Assert.Equal(HttpStatusCode.NotFound, forbiddenResponse.StatusCode);

        var csrf = await GetCsrfToken(organizer);
        using var moderationResponse = await PatchJson(organizer,
            $"/api/v1/participation-requests/{requestId}", new { status = "Approved" }, csrf);
        Assert.Equal(HttpStatusCode.OK, moderationResponse.StatusCode);

        using var participantEventResponse = await participant.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.OK, participantEventResponse.StatusCode);
        using var participantEventJson = JsonDocument.Parse(await participantEventResponse.Content.ReadAsStringAsync());
        Assert.Equal(1, participantEventJson.RootElement.GetProperty("attendeesCount").GetInt32());
        Assert.Equal("Approved", participantEventJson.RootElement.GetProperty("participationStatus").GetString());

        csrf = await GetCsrfToken(organizer);
        using var updateRequest = new HttpRequestMessage(HttpMethod.Patch, $"/api/v1/events/{eventId}")
        {
            Content = JsonContent.Create(new { venue = "Updated quay" })
        };
        updateRequest.Headers.Add("X-CSRF-TOKEN", csrf);
        using var updateResponse = await organizer.SendAsync(updateRequest);
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
        using var updateJson = JsonDocument.Parse(await updateResponse.Content.ReadAsStringAsync());
        Assert.Equal("Updated quay", updateJson.RootElement.GetProperty("venue").GetString());

        csrf = await GetCsrfToken(organizer);
        using var clearVenue = new HttpRequestMessage(HttpMethod.Patch, $"/api/v1/events/{eventId}")
        {
            Content = JsonContent.Create(new { venue = "" })
        };
        clearVenue.Headers.Add("X-CSRF-TOKEN", csrf);
        using var clearVenueResponse = await organizer.SendAsync(clearVenue);
        Assert.Equal(HttpStatusCode.OK, clearVenueResponse.StatusCode);
        using var clearedVenueJson = JsonDocument.Parse(await clearVenueResponse.Content.ReadAsStringAsync());
        Assert.Equal(JsonValueKind.Null, clearedVenueJson.RootElement.GetProperty("venue").ValueKind);
    }

    [Fact]
    public async Task EventSearchDateRangeFreeOnlyAndMineScopeAreAppliedWithStablePaging()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "filter-owner");
        await Register(participant, "filter-participant");
        var start = DateTimeOffset.UtcNow.AddDays(4);
        var firstId = await CreateEvent(organizer, "Evening concert", "music", "Public", null, start);
        var secondId = await CreateEvent(organizer, "Morning football", "sport", "Public", null, start);
        var excludedId = await CreateEvent(organizer, "Concert next month", "music", "Public", null, start.AddDays(30));

        using var filteredResponse = await participant.GetAsync(
            $"/api/v1/events?q=CONCERT&from={Uri.EscapeDataString(start.AddHours(-1).ToString("O"))}" +
            $"&to={Uri.EscapeDataString(start.AddDays(2).ToString("O"))}&freeOnly=true&pageSize=1");
        Assert.Equal(HttpStatusCode.OK, filteredResponse.StatusCode);
        using var filteredJson = JsonDocument.Parse(await filteredResponse.Content.ReadAsStringAsync());
        Assert.Equal(1, filteredJson.RootElement.GetProperty("total").GetInt32());
        Assert.Equal(firstId, Assert.Single(filteredJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("id").GetGuid());

        var pageRange = $"&from={Uri.EscapeDataString(start.AddHours(-1).ToString("O"))}" +
            $"&to={Uri.EscapeDataString(start.AddDays(2).ToString("O"))}";
        var expectedPageIds = new[] { firstId, secondId }
            .OrderBy(id => id.ToString("D"), StringComparer.Ordinal)
            .ToArray();
        using var firstPageResponse = await participant.GetAsync($"/api/v1/events?page=1&pageSize=1{pageRange}");
        Assert.Equal(HttpStatusCode.OK, firstPageResponse.StatusCode);
        using var firstPageJson = JsonDocument.Parse(await firstPageResponse.Content.ReadAsStringAsync());
        var firstPageItem = Assert.Single(firstPageJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(expectedPageIds[0], firstPageItem.GetProperty("id").GetGuid());

        using var secondPageResponse = await participant.GetAsync($"/api/v1/events?page=2&pageSize=1{pageRange}");
        Assert.Equal(HttpStatusCode.OK, secondPageResponse.StatusCode);
        using var secondPageJson = JsonDocument.Parse(await secondPageResponse.Content.ReadAsStringAsync());
        var secondPageItem = Assert.Single(secondPageJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(expectedPageIds[1], secondPageItem.GetProperty("id").GetGuid());

        using var unauthenticatedClient = factory.CreateClient();
        using var anonymousMineResponse = await unauthenticatedClient.GetAsync("/api/v1/events?scope=mine");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousMineResponse.StatusCode);

        Assert.NotEqual(Guid.Empty, firstId);
        Assert.NotEqual(Guid.Empty, excludedId);
    }

    [Fact]
    public async Task PrivateVenueIsHiddenUntilParticipationIsApproved()
    {
        using var organizer = CreateClient();
        using var applicant = CreateClient();
        using var stranger = factory.CreateClient();
        await Register(organizer, "private-owner");
        await Register(applicant, "private-applicant");
        var eventId = await CreateEvent(organizer, "Invitation-only gathering", "gathering", "Private", "Private address");

        using var publicList = await stranger.GetAsync("/api/v1/events?q=Invitation-only");
        Assert.Equal(HttpStatusCode.OK, publicList.StatusCode);
        using var publicListJson = JsonDocument.Parse(await publicList.Content.ReadAsStringAsync());
        Assert.Empty(publicListJson.RootElement.GetProperty("items").EnumerateArray());
        using var hiddenEvent = await stranger.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.NotFound, hiddenEvent.StatusCode);

        using var request = await PostJson(applicant, $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var requestJson = JsonDocument.Parse(await request.Content.ReadAsStringAsync());
        using var applicantEvent = await applicant.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.OK, applicantEvent.StatusCode);
        using var applicantJson = JsonDocument.Parse(await applicantEvent.Content.ReadAsStringAsync());
        Assert.Equal(JsonValueKind.Null, applicantJson.RootElement.GetProperty("venue").ValueKind);
        Assert.Equal("Pending", applicantJson.RootElement.GetProperty("participationStatus").GetString());

        using var applicantMine = await applicant.GetAsync("/api/v1/events?scope=mine");
        Assert.Equal(HttpStatusCode.OK, applicantMine.StatusCode);
        using var applicantMineJson = JsonDocument.Parse(await applicantMine.Content.ReadAsStringAsync());
        var privateItem = Assert.Single(applicantMineJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(eventId, privateItem.GetProperty("id").GetGuid());
        Assert.Equal(JsonValueKind.Null, privateItem.GetProperty("venue").ValueKind);

        var csrf = await GetCsrfToken(organizer);
        using var approve = await PatchJson(organizer,
            $"/api/v1/participation-requests/{requestJson.RootElement.GetProperty("id").GetGuid()}",
            new { status = "Approved" }, csrf);
        Assert.Equal(HttpStatusCode.OK, approve.StatusCode);
        using var approvedEvent = await applicant.GetAsync($"/api/v1/events/{eventId}");
        using var approvedJson = JsonDocument.Parse(await approvedEvent.Content.ReadAsStringAsync());
        Assert.Equal("Private address", approvedJson.RootElement.GetProperty("venue").GetString());
    }

    [Fact]
    public async Task EventCreationRejectsUnknownCategoryAndAcceptsNullableVenue()
    {
        using var organizer = CreateClient();
        await Register(organizer, "category-owner");
        var csrf = await GetCsrfToken(organizer);
        using var invalidResponse = await PostJson(organizer, "/api/v1/events", EventBody(
            "Unsupported category", "education", "Public", null, DateTimeOffset.UtcNow.AddDays(2)), csrf);
        Assert.Equal(HttpStatusCode.BadRequest, invalidResponse.StatusCode);

        using var validResponse = await PostJson(organizer, "/api/v1/events", EventBody(
            "Community festival", "festival", "Public", null, DateTimeOffset.UtcNow.AddDays(3)), csrf);
        Assert.Equal(HttpStatusCode.Created, validResponse.StatusCode);
        using var validJson = JsonDocument.Parse(await validResponse.Content.ReadAsStringAsync());
        Assert.Equal(JsonValueKind.Null, validJson.RootElement.GetProperty("venue").ValueKind);
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        var csrf = await GetCsrfToken(client);
        using var response = await PostJson(client, "/api/v1/auth/register", new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Test participant"
        }, csrf);
        Assert.True(response.StatusCode == HttpStatusCode.Created,
            $"Registration failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateEvent(
        HttpClient client,
        string title,
        string category,
        string visibility,
        string? venue,
        DateTimeOffset? startsAt = null)
    {
        var csrf = await GetCsrfToken(client);
        using var response = await PostJson(client, "/api/v1/events",
            EventBody(title, category, visibility, venue, startsAt ?? DateTimeOffset.UtcNow.AddDays(2)), csrf);
        Assert.True(response.StatusCode == HttpStatusCode.Created,
            $"Event creation failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static object EventBody(string title, string category, string visibility, string? venue, DateTimeOffset startsAt) => new
    {
        title,
        description = "Event API integration test",
        category,
        startsAt,
        endsAt = startsAt.AddHours(2),
        visibility,
        capacity = 20,
        latitude = 50.45,
        longitude = 30.52,
        venue
    };

    private static async Task<string> GetCsrfToken(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static async Task<HttpResponseMessage> PostJson(HttpClient client, string path, object body, string token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> PostJson(HttpClient client, string path, object body)
    {
        var token = await GetCsrfToken(client);
        return await PostJson(client, path, body, token);
    }

    private static async Task<HttpResponseMessage> PatchJson(HttpClient client, string path, object body, string token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Patch, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    public void Dispose() => factory.Dispose();
}

public sealed class EventRecordValidationTests
{
    [Theory]
    [InlineData("music")]
    [InlineData("sport")]
    [InlineData("it")]
    [InlineData("food")]
    [InlineData("art")]
    [InlineData("gathering")]
    [InlineData("party")]
    [InlineData("festival")]
    public void AcceptedCategorySlugsPassEventValidation(string category)
    {
        var item = CreateValidEvent(category);

        Assert.True(item.IsValid(DateTimeOffset.UtcNow));
    }

    [Fact]
    public void UnknownCategoryAndVenueLongerThan120CharactersAreRejected()
    {
        var item = CreateValidEvent("education");
        Assert.False(item.IsValid(DateTimeOffset.UtcNow));

        item = CreateValidEvent("music");
        item.Venue = new string('x', 121);
        Assert.False(item.IsValid(DateTimeOffset.UtcNow));
    }

    private static EventRecord CreateValidEvent(string category) => new()
    {
        OrganizerId = Guid.NewGuid(),
        Title = "Local event",
        Description = "Description",
        Category = category,
        StartsAt = DateTimeOffset.UtcNow.AddDays(1),
        EndsAt = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
        Visibility = EventVisibility.Public,
        Capacity = 20,
        PublicLatitude = 50.45,
        PublicLongitude = 30.52,
        Venue = null
    };
}
