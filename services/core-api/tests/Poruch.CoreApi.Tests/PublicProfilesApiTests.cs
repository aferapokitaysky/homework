using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Poruch.CoreApi.Tests;

public sealed class PublicProfilesApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public PublicProfilesApiTests(PostgresFixture fixture)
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
    public async Task InterestsArePrivateUntilOwnerOptsInAndProfileContainsOnlyAllowedFields()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var ownerId = await Register(owner, "profile-owner");
        await Register(viewer, "profile-viewer");

        using var defaultProfile = await owner.GetAsync("/api/v1/me/profile");
        Assert.Equal(HttpStatusCode.OK, defaultProfile.StatusCode);
        using var defaultJson = JsonDocument.Parse(await defaultProfile.Content.ReadAsStringAsync());
        Assert.False(defaultJson.RootElement.GetProperty("showInterestsOnProfile").GetBoolean());

        using var anonymous = factory.CreateClient();
        using var anonymousProfile = await anonymous.GetAsync($"/api/v1/users/{ownerId}/profile");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousProfile.StatusCode);
        using var missingProfile = await viewer.GetAsync($"/api/v1/users/{Guid.NewGuid()}/profile");
        Assert.Equal(HttpStatusCode.NotFound, missingProfile.StatusCode);

        using var hiddenResponse = await viewer.GetAsync($"/api/v1/users/{ownerId}/profile");
        Assert.Equal(HttpStatusCode.OK, hiddenResponse.StatusCode);
        using var hiddenJson = JsonDocument.Parse(await hiddenResponse.Content.ReadAsStringAsync());
        var hidden = hiddenJson.RootElement;
        Assert.Equal(ownerId, hidden.GetProperty("id").GetGuid());
        Assert.Equal("Test participant", hidden.GetProperty("displayName").GetString());
        Assert.True(hidden.GetProperty("interests").ValueKind == JsonValueKind.Null);
        Assert.False(hidden.GetProperty("isFollowing").GetBoolean());
        Assert.Equal("None", hidden.GetProperty("friendshipStatus").GetString());
        Assert.False(hidden.TryGetProperty("email", out _));
        Assert.False(hidden.TryGetProperty("phoneNumber", out _));
        Assert.False(hidden.TryGetProperty("latitude", out _));
        Assert.False(hidden.TryGetProperty("longitude", out _));

        using var optIn = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = new[] { "Music", " Board games " },
            showInterestsOnProfile = true
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, optIn.StatusCode);
        using var optInJson = JsonDocument.Parse(await optIn.Content.ReadAsStringAsync());
        Assert.True(optInJson.RootElement.GetProperty("showInterestsOnProfile").GetBoolean());

        using var visibleResponse = await viewer.GetAsync($"/api/v1/users/{ownerId}/profile");
        using var visibleJson = JsonDocument.Parse(await visibleResponse.Content.ReadAsStringAsync());
        var visibleInterests = visibleJson.RootElement.GetProperty("interests").EnumerateArray()
            .Select(item => item.GetString()).ToArray();
        Assert.Equal(new[] { "Music", "Board games" }, visibleInterests);

        using var optOut = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, optOut.StatusCode);
        using var emptyButVisible = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = true
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, emptyButVisible.StatusCode);
        using var visibleEmptyResponse = await viewer.GetAsync($"/api/v1/users/{ownerId}/profile");
        using var visibleEmptyJson = JsonDocument.Parse(await visibleEmptyResponse.Content.ReadAsStringAsync());
        Assert.Empty(visibleEmptyJson.RootElement.GetProperty("interests").EnumerateArray());
    }

    [Fact]
    public async Task PublicProfileReportsFollowAndFriendshipStateFromViewerPerspective()
    {
        using var viewer = CreateClient();
        using var target = CreateClient();
        var viewerId = await Register(viewer, "state-viewer");
        var targetId = await Register(target, "state-target");

        Assert.Equal("None", await FriendshipStatus(viewer, targetId));
        using var follow = await Send(viewer, HttpMethod.Put, $"/api/v1/users/{targetId}/follow", await Csrf(viewer));
        Assert.Equal(HttpStatusCode.NoContent, follow.StatusCode);
        using (var followed = await GetProfile(viewer, targetId))
        {
            using var json = JsonDocument.Parse(await followed.Content.ReadAsStringAsync());
            Assert.True(json.RootElement.GetProperty("isFollowing").GetBoolean());
        }

        using var incoming = await Post(target, $"/api/v1/users/{viewerId}/friend-requests", await Csrf(target));
        Assert.Equal(HttpStatusCode.Created, incoming.StatusCode);
        Assert.Equal("PendingIncoming", await FriendshipStatus(viewer, targetId));

        using var cancelIncoming = await Send(target, HttpMethod.Delete, $"/api/v1/friend-requests/{viewerId}", await Csrf(target));
        Assert.Equal(HttpStatusCode.NoContent, cancelIncoming.StatusCode);
        using var outgoing = await Post(viewer, $"/api/v1/users/{targetId}/friend-requests", await Csrf(viewer));
        Assert.Equal(HttpStatusCode.Created, outgoing.StatusCode);
        Assert.Equal("PendingOutgoing", await FriendshipStatus(viewer, targetId));

        using var accepted = await Patch(target, $"/api/v1/friend-requests/{viewerId}", new { decision = "Accept" }, await Csrf(target));
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        Assert.Equal("Accepted", await FriendshipStatus(viewer, targetId));
    }

    [Fact]
    public async Task ProfileUpdateValidatesNormalizedFieldsAndAcceptsLimits()
    {
        using var owner = CreateClient();
        await Register(owner, "profile-validation");
        var csrf = await Csrf(owner);

        using var whitespaceName = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "  ",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false
        }, csrf);
        Assert.Equal(HttpStatusCode.BadRequest, whitespaceName.StatusCode);
        using var oversizedInterest = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Valid name",
            interests = new[] { new string('x', 41) },
            showInterestsOnProfile = false
        }, csrf);
        Assert.Equal(HttpStatusCode.BadRequest, oversizedInterest.StatusCode);
        using var tooManyInterests = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Valid name",
            interests = Enumerable.Range(0, 21).Select(index => $"tag-{index}").ToArray(),
            showInterestsOnProfile = false
        }, csrf);
        Assert.Equal(HttpStatusCode.BadRequest, tooManyInterests.StatusCode);

        using var valid = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "  Valid name  ",
            interests = new[] { new string('x', 40) },
            showInterestsOnProfile = false
        }, csrf);
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);
        using var validJson = JsonDocument.Parse(await valid.Content.ReadAsStringAsync());
        Assert.Equal("Valid name", validJson.RootElement.GetProperty("displayName").GetString());
        Assert.Equal(40, Assert.Single(validJson.RootElement.GetProperty("interests").EnumerateArray()).GetString()?.Length);
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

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

    private static async Task<string> FriendshipStatus(HttpClient client, Guid userId)
    {
        using var response = await GetProfile(client, userId);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("friendshipStatus").GetString()!;
    }

    private static Task<HttpResponseMessage> GetProfile(HttpClient client, Guid userId) =>
        client.GetAsync($"/api/v1/users/{userId}/profile");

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
