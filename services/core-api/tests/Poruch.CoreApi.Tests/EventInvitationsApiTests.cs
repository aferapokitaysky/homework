using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Tests;

public sealed class EventInvitationsApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public EventInvitationsApiTests(PostgresFixture fixture)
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
    public async Task OrganizerAndAdminCanInviteOrganizerFriendsAndOnlyRecipientCanAcceptPrivateEvent()
    {
        using var organizer = CreateClient();
        using var friend = CreateClient();
        using var outsider = CreateClient();
        using var admin = CreateClient();
        var organizerId = await Register(organizer, "invitation-owner");
        var friendId = await Register(friend, "invitation-friend");
        await Register(outsider, "invitation-outsider");
        var adminId = await Register(admin, "invitation-admin");
        var adminEmail = await MakeAdmin(adminId);
        await Login(admin, adminEmail);
        await AddFriend(organizer, friend, organizerId, friendId);
        var eventId = await CreateEvent(organizer, "Private invitation", "Private", 4);

        using var hidden = await friend.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);

        using var nonManagerList = await outsider.GetAsync($"/api/v1/events/{eventId}/invitations/friends");
        Assert.Equal(HttpStatusCode.NotFound, nonManagerList.StatusCode);
        using var nonManagerInvite = await Post(outsider, $"/api/v1/events/{eventId}/invitations", new { userId = friendId });
        Assert.Equal(HttpStatusCode.NotFound, nonManagerInvite.StatusCode);
        using var nonFriendInvite = await Post(organizer, $"/api/v1/events/{eventId}/invitations", new { userId = await UserId(outsider) });
        Assert.Equal(HttpStatusCode.BadRequest, nonFriendInvite.StatusCode);

        using var invite = await Post(admin, $"/api/v1/events/{eventId}/invitations", new { userId = friendId });
        Assert.Equal(HttpStatusCode.Created, invite.StatusCode);
        using var inviteJson = JsonDocument.Parse(await invite.Content.ReadAsStringAsync());
        var invitationId = inviteJson.RootElement.GetProperty("id").GetGuid();

        using var visibleToInvitee = await friend.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.OK, visibleToInvitee.StatusCode);
        using var strangerInbox = await outsider.GetAsync("/api/v1/event-invitations");
        Assert.True(strangerInbox.StatusCode == HttpStatusCode.OK,
            $"Inbox failed: {strangerInbox.StatusCode} {await strangerInbox.Content.ReadAsStringAsync()}");
        using var strangerInboxJson = JsonDocument.Parse(await strangerInbox.Content.ReadAsStringAsync());
        Assert.Empty(strangerInboxJson.RootElement.GetProperty("items").EnumerateArray());
        using var wrongRecipient = await Patch(outsider, $"/api/v1/event-invitations/{invitationId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.NotFound, wrongRecipient.StatusCode);

        using var accept = await Patch(friend, $"/api/v1/event-invitations/{invitationId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.OK, accept.StatusCode);
        using var duplicateAccept = await Patch(friend, $"/api/v1/event-invitations/{invitationId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.Conflict, duplicateAccept.StatusCode);

        using var revokedInvite = await Post(organizer, $"/api/v1/events/{eventId}/invitations", new { userId = friendId });
        Assert.Equal(HttpStatusCode.Conflict, revokedInvite.StatusCode);
        using var invitationInbox = await friend.GetAsync("/api/v1/event-invitations");
        using var inboxJson = JsonDocument.Parse(await invitationInbox.Content.ReadAsStringAsync());
        Assert.Equal("Accepted", Assert.Single(inboxJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("status").GetString());

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.ParticipationRequests.CountAsync(item => item.EventId == eventId && item.UserId == friendId));
        Assert.Equal("Approved", (await db.ParticipationRequests.SingleAsync(item => item.EventId == eventId && item.UserId == friendId)).Status.ToString());
    }

    [Fact]
    public async Task DeclinedInvitationDoesNotCreateParticipationAndCanBeReissued()
    {
        using var organizer = CreateClient();
        using var friend = CreateClient();
        var organizerId = await Register(organizer, "decline-owner");
        var friendId = await Register(friend, "decline-friend");
        await AddFriend(organizer, friend, organizerId, friendId);
        var eventId = await CreateEvent(organizer, "Declined invite", "Public", 3);
        var invitationId = await CreateInvitation(organizer, eventId, friendId);

        using var decline = await Patch(friend, $"/api/v1/event-invitations/{invitationId}", new { decision = "Decline" });
        Assert.Equal(HttpStatusCode.OK, decline.StatusCode);
        using var rejectedRepeat = await Patch(friend, $"/api/v1/event-invitations/{invitationId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.Conflict, rejectedRepeat.StatusCode);

        using var reissued = await Post(organizer, $"/api/v1/events/{eventId}/invitations", new { userId = friendId });
        Assert.Equal(HttpStatusCode.Created, reissued.StatusCode);
        using var inbox = await friend.GetAsync("/api/v1/event-invitations");
        Assert.True(inbox.StatusCode == HttpStatusCode.OK,
            $"Inbox failed: {inbox.StatusCode} {await inbox.Content.ReadAsStringAsync()}");
        using var inboxJson = JsonDocument.Parse(await inbox.Content.ReadAsStringAsync());
        var invitation = Assert.Single(inboxJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal("Pending", invitation.GetProperty("status").GetString());
        Assert.Empty(await ParticipationRows(eventId, friendId));
    }

    [Fact]
    public async Task InvitationCannotBeAcceptedAfterOrganizerFriendshipEndsOrEventIsCancelled()
    {
        using var organizer = CreateClient();
        using var friend = CreateClient();
        using var secondFriend = CreateClient();
        var organizerId = await Register(organizer, "revoked-owner");
        var friendId = await Register(friend, "revoked-friend");
        var secondFriendId = await Register(secondFriend, "cancelled-friend");
        await AddFriend(organizer, friend, organizerId, friendId);
        await AddFriend(organizer, secondFriend, organizerId, secondFriendId);

        var eventId = await CreateEvent(organizer, "Friendship removed", "Private", 2);
        var invitationId = await CreateInvitation(organizer, eventId, friendId);
        using var removeFriend = await Delete(organizer, $"/api/v1/users/{friendId}/friend");
        Assert.Equal(HttpStatusCode.NoContent, removeFriend.StatusCode);
        using var acceptAfterRemoval = await Patch(friend, $"/api/v1/event-invitations/{invitationId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.Conflict, acceptAfterRemoval.StatusCode);
        using var privateEventAfterRemoval = await friend.GetAsync($"/api/v1/events/{eventId}");
        Assert.Equal(HttpStatusCode.NotFound, privateEventAfterRemoval.StatusCode);

        var cancelledEventId = await CreateEvent(organizer, "Cancelled invitation", "Public", 2);
        var cancelledInvitationId = await CreateInvitation(organizer, cancelledEventId, secondFriendId);
        using var cancelEvent = await Delete(organizer, $"/api/v1/events/{cancelledEventId}");
        Assert.Equal(HttpStatusCode.NoContent, cancelEvent.StatusCode);
        using var acceptCancelled = await Patch(secondFriend, $"/api/v1/event-invitations/{cancelledInvitationId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.Conflict, acceptCancelled.StatusCode);
        Assert.Empty(await ParticipationRows(cancelledEventId, secondFriendId));
    }

    [Fact]
    public async Task ConcurrentAcceptsRespectCapacityAndCreateOnlyOneParticipation()
    {
        using var organizer = CreateClient();
        using var firstFriend = CreateClient();
        using var secondFriend = CreateClient();
        var organizerId = await Register(organizer, "capacity-invite-owner");
        var firstId = await Register(firstFriend, "capacity-invite-first");
        var secondId = await Register(secondFriend, "capacity-invite-second");
        await AddFriend(organizer, firstFriend, organizerId, firstId);
        await AddFriend(organizer, secondFriend, organizerId, secondId);
        var eventId = await CreateEvent(organizer, "One seat", "Public", 1);
        var firstInvitationId = await CreateInvitation(organizer, eventId, firstId);
        var secondInvitationId = await CreateInvitation(organizer, eventId, secondId);

        var results = await Task.WhenAll(
            Patch(firstFriend, $"/api/v1/event-invitations/{firstInvitationId}", new { decision = "Accept" }),
            Patch(secondFriend, $"/api/v1/event-invitations/{secondInvitationId}", new { decision = "Accept" }));
        Assert.Single(results, response => response.StatusCode == HttpStatusCode.OK);
        Assert.Single(results, response => response.StatusCode == HttpStatusCode.Conflict);
        foreach (var response in results) response.Dispose();

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.ParticipationRequests.CountAsync(item =>
            item.EventId == eventId && item.Status == Poruch.CoreApi.Domain.ParticipationStatus.Approved));
    }

    public void Dispose() => factory.Dispose();

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        using var response = await Post(client, "/api/v1/auth/register", new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Invitation test"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private async Task<string> MakeAdmin(Guid userId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var manager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = await manager.FindByIdAsync(userId.ToString());
        Assert.NotNull(user);
        var result = await manager.AddToRoleAsync(user!, "admin");
        Assert.True(result.Succeeded);
        return user!.Email!;
    }

    private static async Task Login(HttpClient client, string email)
    {
        using var logout = await Post(client, "/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        var csrf = await Csrf(client);
        using var response = await Post(client, "/api/v1/auth/login", new
        {
            email,
            password = "MvpPassword2026"
        }, csrf);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private async Task<Guid> UserId(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/me");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task AddFriend(HttpClient organizer, HttpClient friend, Guid organizerId, Guid friendId)
    {
        using var request = await Post(organizer, $"/api/v1/users/{friendId}/friend-requests", new { });
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var accepted = await Patch(friend, $"/api/v1/friend-requests/{organizerId}", new { decision = "Accept" });
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
    }

    private async Task<Guid> CreateEvent(HttpClient organizer, string title, string visibility, int capacity)
    {
        var startsAt = DateTimeOffset.UtcNow.AddDays(3);
        using var response = await Post(organizer, "/api/v1/events", new
        {
            title,
            description = "Invitation API test",
            category = "gathering",
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility,
            capacity,
            latitude = 50.45,
            longitude = 30.52,
            venue = "Test venue"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateInvitation(HttpClient organizer, Guid eventId, Guid inviteeId)
    {
        using var response = await Post(organizer, $"/api/v1/events/{eventId}/invitations", new { userId = inviteeId });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private async Task<List<Guid>> ParticipationRows(Guid eventId, Guid inviteeId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.ParticipationRequests.AsNoTracking()
            .Where(item => item.EventId == eventId && item.UserId == inviteeId)
            .Select(item => item.Id)
            .ToListAsync();
    }

    private static async Task<HttpResponseMessage> Post(HttpClient client, string path, object body, string? csrf = null)
    {
        csrf ??= await Csrf(client);
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> Patch(HttpClient client, string path, object body, string? csrf = null)
    {
        csrf ??= await Csrf(client);
        using var request = new HttpRequestMessage(HttpMethod.Patch, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> Delete(HttpClient client, string path)
    {
        var csrf = await Csrf(client);
        using var request = new HttpRequestMessage(HttpMethod.Delete, path);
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
}
