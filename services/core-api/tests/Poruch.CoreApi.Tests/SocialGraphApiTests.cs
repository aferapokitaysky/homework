using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Poruch.CoreApi.Tests;

public sealed class SocialGraphApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public SocialGraphApiTests(PostgresFixture fixture)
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
    public async Task FollowIsOneWayIdempotentAndListsArePrivate()
    {
        using var alice = CreateClient();
        using var bob = CreateClient();
        using var stranger = CreateClient();
        var aliceId = await Register(alice, "alice");
        var bobId = await Register(bob, "bob");
        await Register(stranger, "stranger");
        using var anonymous = factory.CreateClient();
        using var anonymousRead = await anonymous.GetAsync($"/api/v1/users/{aliceId}/followers");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousRead.StatusCode);
        using var anonymousFollow = await Send(anonymous, HttpMethod.Put, $"/api/v1/users/{aliceId}/follow", null);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousFollow.StatusCode);
        using var missingUser = await alice.GetAsync($"/api/v1/users/{Guid.NewGuid()}/followers");
        Assert.Equal(HttpStatusCode.NotFound, missingUser.StatusCode);

        using var selfFollow = await Send(alice, HttpMethod.Put, $"/api/v1/users/{aliceId}/follow", await Csrf(alice));
        Assert.Equal(HttpStatusCode.BadRequest, selfFollow.StatusCode);

        using var follow = await Send(bob, HttpMethod.Put, $"/api/v1/users/{aliceId}/follow", await Csrf(bob));
        Assert.Equal(HttpStatusCode.NoContent, follow.StatusCode);
        using var repeat = await Send(bob, HttpMethod.Put, $"/api/v1/users/{aliceId}/follow", await Csrf(bob));
        Assert.Equal(HttpStatusCode.NoContent, repeat.StatusCode);

        using var aliceFollowers = await alice.GetAsync($"/api/v1/users/{aliceId}/followers");
        Assert.True(aliceFollowers.StatusCode == HttpStatusCode.OK,
            $"Followers request failed: {aliceFollowers.StatusCode} {await aliceFollowers.Content.ReadAsStringAsync()}");
        using var followersJson = JsonDocument.Parse(await aliceFollowers.Content.ReadAsStringAsync());
        var follower = Assert.Single(followersJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(bobId, follower.GetProperty("id").GetGuid());
        Assert.Equal("Test participant", follower.GetProperty("displayName").GetString());
        Assert.False(follower.TryGetProperty("email", out _));
        Assert.False(follower.TryGetProperty("latitude", out _));
        Assert.False(follower.TryGetProperty("longitude", out _));

        using var hiddenList = await stranger.GetAsync($"/api/v1/users/{aliceId}/followers");
        Assert.Equal(HttpStatusCode.NotFound, hiddenList.StatusCode);
        using var bobFollowing = await bob.GetAsync($"/api/v1/users/{bobId}/following");
        using var followingJson = JsonDocument.Parse(await bobFollowing.Content.ReadAsStringAsync());
        Assert.Equal(aliceId, Assert.Single(followingJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("id").GetGuid());

        var csrf = await Csrf(alice);
        using var selfUnfollow = await Send(alice, HttpMethod.Delete, $"/api/v1/users/{aliceId}/follow", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, selfUnfollow.StatusCode);
        using var unfollow = await Send(bob, HttpMethod.Delete, $"/api/v1/users/{aliceId}/follow", await Csrf(bob));
        Assert.Equal(HttpStatusCode.NoContent, unfollow.StatusCode);
        using var emptyFollowers = await alice.GetAsync($"/api/v1/users/{aliceId}/followers");
        using var emptyJson = JsonDocument.Parse(await emptyFollowers.Content.ReadAsStringAsync());
        Assert.Empty(emptyJson.RootElement.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task FriendshipRequiresRecipientAcceptanceAndGrantsListAccessOnlyAfterAcceptance()
    {
        using var alice = CreateClient();
        using var bob = CreateClient();
        using var stranger = CreateClient();
        var aliceId = await Register(alice, "friend-alice");
        var bobId = await Register(bob, "friend-bob");
        await Register(stranger, "friend-stranger");

        using var anonymous = factory.CreateClient();
        using var anonymousRequest = await Post(anonymous, $"/api/v1/users/{bobId}/friend-requests", null);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousRequest.StatusCode);
        using var missingCsrf = await Post(alice, $"/api/v1/users/{bobId}/friend-requests", null);
        Assert.Equal(HttpStatusCode.BadRequest, missingCsrf.StatusCode);
        using var selfRequest = await Post(alice, $"/api/v1/users/{aliceId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.BadRequest, selfRequest.StatusCode);

        using var request = await Post(alice, $"/api/v1/users/{bobId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var requestJson = JsonDocument.Parse(await request.Content.ReadAsStringAsync());
        Assert.Equal("Pending", requestJson.RootElement.GetProperty("status").GetString());
        Assert.Equal(aliceId, requestJson.RootElement.GetProperty("requestedByUserId").GetGuid());

        using var duplicate = await Post(alice, $"/api/v1/users/{bobId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        using var incoming = await bob.GetAsync("/api/v1/friend-requests?direction=incoming");
        Assert.Equal(HttpStatusCode.OK, incoming.StatusCode);
        using var incomingJson = JsonDocument.Parse(await incoming.Content.ReadAsStringAsync());
        Assert.Equal(aliceId, Assert.Single(incomingJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("id").GetGuid());
        using var outgoing = await alice.GetAsync("/api/v1/friend-requests?direction=outgoing");
        using var outgoingJson = JsonDocument.Parse(await outgoing.Content.ReadAsStringAsync());
        Assert.Equal(bobId, Assert.Single(outgoingJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("id").GetGuid());
        using var reversePendingRequest = await Post(bob, $"/api/v1/users/{aliceId}/friend-requests", await Csrf(bob));
        Assert.Equal(HttpStatusCode.Conflict, reversePendingRequest.StatusCode);

        using var pendingList = await alice.GetAsync($"/api/v1/users/{aliceId}/friends");
        Assert.True(pendingList.StatusCode == HttpStatusCode.OK,
            $"Friends request failed: {pendingList.StatusCode} {await pendingList.Content.ReadAsStringAsync()}");
        using var pendingJson = JsonDocument.Parse(await pendingList.Content.ReadAsStringAsync());
        Assert.Empty(pendingJson.RootElement.GetProperty("items").EnumerateArray());
        using var strangerList = await stranger.GetAsync($"/api/v1/users/{aliceId}/friends");
        Assert.Equal(HttpStatusCode.NotFound, strangerList.StatusCode);

        using var unauthorizedDecision = await Patch(bob, $"/api/v1/friend-requests/{aliceId}", new { decision = "Accept" }, null);
        Assert.Equal(HttpStatusCode.BadRequest, unauthorizedDecision.StatusCode);
        using var wrongRecipient = await Patch(stranger, $"/api/v1/friend-requests/{aliceId}", new { decision = "Accept" }, await Csrf(stranger));
        Assert.Equal(HttpStatusCode.NotFound, wrongRecipient.StatusCode);
        using var accept = await Patch(bob, $"/api/v1/friend-requests/{aliceId}", new { decision = "Accept" }, await Csrf(bob));
        Assert.Equal(HttpStatusCode.OK, accept.StatusCode);
        using var acceptedJson = JsonDocument.Parse(await accept.Content.ReadAsStringAsync());
        Assert.Equal("Accepted", acceptedJson.RootElement.GetProperty("status").GetString());
        using var requestAfterAcceptance = await Post(alice, $"/api/v1/users/{bobId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.Conflict, requestAfterAcceptance.StatusCode);

        using var aliceFriends = await alice.GetAsync($"/api/v1/users/{aliceId}/friends");
        using var friendsJson = JsonDocument.Parse(await aliceFriends.Content.ReadAsStringAsync());
        var friend = Assert.Single(friendsJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(bobId, friend.GetProperty("id").GetGuid());
        Assert.False(friend.TryGetProperty("email", out _));
        using var bobFriends = await bob.GetAsync($"/api/v1/users/{aliceId}/friends");
        Assert.Equal(HttpStatusCode.OK, bobFriends.StatusCode);
        using var strangerAfterAcceptance = await stranger.GetAsync($"/api/v1/users/{aliceId}/friends");
        Assert.Equal(HttpStatusCode.NotFound, strangerAfterAcceptance.StatusCode);

        using var removeFriend = await Send(alice, HttpMethod.Delete,
            $"/api/v1/users/{bobId}/friend", await Csrf(alice));
        Assert.Equal(HttpStatusCode.NoContent, removeFriend.StatusCode);
        using var removedFriends = await alice.GetAsync($"/api/v1/users/{aliceId}/friends");
        using var removedFriendsJson = JsonDocument.Parse(await removedFriends.Content.ReadAsStringAsync());
        Assert.Empty(removedFriendsJson.RootElement.GetProperty("items").EnumerateArray());

        using var requestAfterRemoval = await Post(alice,
            $"/api/v1/users/{bobId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.Created, requestAfterRemoval.StatusCode);
        using var wrongSenderCancel = await Send(bob, HttpMethod.Delete,
            $"/api/v1/friend-requests/{aliceId}", await Csrf(bob));
        Assert.Equal(HttpStatusCode.NotFound, wrongSenderCancel.StatusCode);
        using var cancel = await Send(alice, HttpMethod.Delete,
            $"/api/v1/friend-requests/{bobId}", await Csrf(alice));
        Assert.Equal(HttpStatusCode.NoContent, cancel.StatusCode);
        using var cancelledOutgoing = await alice.GetAsync("/api/v1/friend-requests?direction=outgoing");
        using var cancelledJson = JsonDocument.Parse(await cancelledOutgoing.Content.ReadAsStringAsync());
        Assert.Empty(cancelledJson.RootElement.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task RejectedRequestCanOnlyBeRetriedByTheUserWhoRejectedIt()
    {
        using var alice = CreateClient();
        using var bob = CreateClient();
        var aliceId = await Register(alice, "reject-alice");
        var bobId = await Register(bob, "reject-bob");

        using var request = await Post(alice, $"/api/v1/users/{bobId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var reject = await Patch(bob, $"/api/v1/friend-requests/{aliceId}", new { decision = "Reject" }, await Csrf(bob));
        Assert.Equal(HttpStatusCode.OK, reject.StatusCode);
        using var rejectedJson = JsonDocument.Parse(await reject.Content.ReadAsStringAsync());
        Assert.Equal("Rejected", rejectedJson.RootElement.GetProperty("status").GetString());

        using var retryByRequester = await Post(alice, $"/api/v1/users/{bobId}/friend-requests", await Csrf(alice));
        Assert.Equal(HttpStatusCode.Conflict, retryByRequester.StatusCode);
        using var retryByRecipient = await Post(bob, $"/api/v1/users/{aliceId}/friend-requests", await Csrf(bob));
        Assert.Equal(HttpStatusCode.OK, retryByRecipient.StatusCode);
        using var retryJson = JsonDocument.Parse(await retryByRecipient.Content.ReadAsStringAsync());
        Assert.Equal("Pending", retryJson.RootElement.GetProperty("status").GetString());
        Assert.Equal(bobId, retryJson.RootElement.GetProperty("requestedByUserId").GetGuid());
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

    private static async Task<string> Csrf(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static Task<HttpResponseMessage> Post(HttpClient client, string path, string? token) =>
        Send(client, HttpMethod.Post, path, token, new { });

    private static Task<HttpResponseMessage> Post(HttpClient client, string path, object body, string? token) =>
        Send(client, HttpMethod.Post, path, token, body);

    private static async Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string path, string? token, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (token is not null) request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> Patch(HttpClient client, string path, object body, string? token) =>
        Send(client, HttpMethod.Patch, path, token, body);

    public void Dispose() => factory.Dispose();
}
