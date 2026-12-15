using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Poruch.CoreApi.Tests;

public sealed class ProfileContactPrivacyEdgeTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public ProfileContactPrivacyEdgeTests(PostgresFixture fixture)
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
    }

    [Fact]
    public async Task FollowAloneDoesNotGrantContactAccess()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var ownerId = await Register(owner, "follow-contact-owner");
        await Register(viewer, "follow-contact-viewer");
        await EnableContacts(owner);

        using var follow = await Send(viewer, HttpMethod.Put, $"/api/v1/users/{ownerId}/follow", await Csrf(viewer));
        Assert.Equal(HttpStatusCode.NoContent, follow.StatusCode);

        await AssertContactsHidden(viewer, ownerId);
    }

    [Fact]
    public async Task PendingFriendRequestDoesNotGrantContactAccess()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var ownerId = await Register(owner, "pending-friend-owner");
        await Register(viewer, "pending-friend-viewer");
        await EnableContacts(owner);

        using var request = await Post(viewer, $"/api/v1/users/{ownerId}/friend-requests", await Csrf(viewer));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);

        await AssertContactsHidden(viewer, ownerId);
    }

    [Fact]
    public async Task PendingParticipationInPublishedPublicEventDoesNotGrantContactAccess()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var ownerId = await Register(owner, "pending-event-owner");
        await Register(viewer, "pending-event-viewer");
        await EnableContacts(owner);
        var eventId = await CreateEvent(owner, "Pending contact access event");

        using var request = await Post(viewer, $"/api/v1/events/{eventId}/participation-requests", new { }, await Csrf(viewer));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);

        await AssertContactsHidden(viewer, ownerId);
    }

    [Fact]
    public async Task ProfilePatchWithoutContactsPreservesSavedContactFields()
    {
        using var owner = CreateClient();
        await Register(owner, "preserve-contacts");
        await SaveContacts(owner, "preserve@example.test", "+380501234567", "preserve_user");

        using var update = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Updated name",
            interests = new[] { "Music" },
            showInterestsOnProfile = false
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var profile = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Equal("preserve@example.test", profile.GetProperty("contactEmail").GetString());
        Assert.Equal("+380501234567", profile.GetProperty("phone").GetString());
        Assert.Equal("@preserve_user", profile.GetProperty("telegram").GetString());
    }

    [Fact]
    public async Task PartialContactsPatchChangesOnlyExplicitFields()
    {
        using var owner = CreateClient();
        await Register(owner, "replace-contacts");
        await SaveContacts(owner, "old@example.test", "+380671234567", "old_user");

        using var update = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false,
            contacts = new { contactEmail = "new@example.test", phone = (string?)null }
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var profile = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Equal("new@example.test", profile.GetProperty("contactEmail").GetString());
        Assert.Null(profile.GetProperty("phone").GetString());
        Assert.Equal("@old_user", profile.GetProperty("telegram").GetString());
    }

    [Fact]
    public async Task PublicProfileResponseIsNotStoredByCaches()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var ownerId = await Register(owner, "no-store-owner");
        await Register(viewer, "no-store-viewer");

        using var response = await viewer.GetAsync($"/api/v1/users/{ownerId}/profile");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
    }

    [Fact]
    public async Task AnonymousPublicProfileRequestReturnsUnauthorized()
    {
        using var owner = CreateClient();
        var ownerId = await Register(owner, "anonymous-profile-owner");
        using var anonymous = factory.CreateClient();

        using var response = await anonymous.GetAsync($"/api/v1/users/{ownerId}/profile");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task EnableContacts(HttpClient owner)
    {
        using var response = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false,
            contacts = new { contactEmail = "owner@example.test", phone = "+380501234567", telegram = "owner_user" },
            showContactsToFriendsAndParticipants = true
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task SaveContacts(HttpClient owner, string email, string phone, string telegram)
    {
        using var response = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false,
            contacts = new { contactEmail = email, phone, telegram }
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<Guid> CreateEvent(HttpClient organizer, string title)
    {
        var startsAt = DateTimeOffset.UtcNow.AddDays(2);
        using var response = await Post(organizer, "/api/v1/events", new
        {
            title,
            description = "Contact privacy edge test",
            category = "gathering",
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility = "Public",
            capacity = 10,
            latitude = 50.45,
            longitude = 30.52,
            venue = "Public venue"
        }, await Csrf(organizer));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        using var response = await Post(client, "/api/v1/auth/register", new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Test participant"
        }, await Csrf(client));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private static async Task AssertContactsHidden(HttpClient viewer, Guid userId)
    {
        var profile = await ReadProfile(viewer, $"/api/v1/users/{userId}/profile");
        Assert.Null(profile.GetProperty("contactEmail").GetString());
        Assert.Null(profile.GetProperty("phone").GetString());
        Assert.Null(profile.GetProperty("telegram").GetString());
    }

    private static async Task<JsonElement> ReadProfile(HttpClient client, string path)
    {
        using var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.Clone();
    }

    private static async Task<string> Csrf(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static Task<HttpResponseMessage> Post(HttpClient client, string path, string token) =>
        Send(client, HttpMethod.Post, path, token, new { });

    private static Task<HttpResponseMessage> Post(HttpClient client, string path, object body, string token) =>
        Send(client, HttpMethod.Post, path, token, body);

    private static Task<HttpResponseMessage> Patch(HttpClient client, string path, object body, string token) =>
        Send(client, HttpMethod.Patch, path, token, body);

    private static Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string path, string? token, object? body = null)
    {
        var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (token is not null) request.Headers.Add("X-CSRF-TOKEN", token);
        return client.SendAsync(request);
    }

    public void Dispose() => factory.Dispose();
}
