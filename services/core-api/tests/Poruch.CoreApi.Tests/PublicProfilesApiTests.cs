using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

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

    [Fact]
    public async Task ContactsStayPrivateUntilOptInAndAcceptedFriendshipAndCanBeRevoked()
    {
        using var owner = CreateClient();
        using var friend = CreateClient();
        using var outsider = CreateClient();
        var ownerId = await Register(owner, "contacts-owner");
        await Register(friend, "contacts-friend");
        await Register(outsider, "contacts-outsider");

        var initial = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.False(initial.GetProperty("showContactsToFriendsAndParticipants").GetBoolean());
        Assert.Null(initial.GetProperty("contactEmail").GetString());
        Assert.Null(initial.GetProperty("phone").GetString());
        Assert.Null(initial.GetProperty("telegram").GetString());

        using var saveContacts = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false,
            contacts = new { contactEmail = "meet@example.test", phone = "+380501234567", telegram = "@meet_user" }
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, saveContacts.StatusCode);
        var ownerProfile = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Equal("meet@example.test", ownerProfile.GetProperty("contactEmail").GetString());
        Assert.Equal("+380501234567", ownerProfile.GetProperty("phone").GetString());
        Assert.Equal("@meet_user", ownerProfile.GetProperty("telegram").GetString());

        var friendId = await CurrentUserId(friend);
        using var request = await Post(owner, $"/api/v1/users/{friendId}/friend-requests", await Csrf(owner));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var accepted = await Patch(friend, $"/api/v1/friend-requests/{ownerId}", new { decision = "Accept" }, await Csrf(friend));
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        await AssertContactsHidden(friend, ownerId);

        using var enableContacts = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false,
            showContactsToFriendsAndParticipants = true
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, enableContacts.StatusCode);

        await AssertContactsHidden(outsider, ownerId);
        await AssertContactsVisible(friend, ownerId, "meet@example.test", "+380501234567", "@meet_user");

        using var removed = await Send(owner, HttpMethod.Delete, $"/api/v1/users/{friendId}/friend", await Csrf(owner));
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        await AssertContactsHidden(friend, ownerId);
    }

    [Fact]
    public async Task OnlyApprovedParticipationInPublishedPublicEventGrantsContactAccess()
    {
        using var owner = CreateClient();
        using var participant = CreateClient();
        using var outsider = CreateClient();
        var ownerId = await Register(owner, "event-contacts-owner");
        await Register(participant, "event-contacts-member");
        await Register(outsider, "event-contacts-outsider");
        using var update = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showInterestsOnProfile = false,
            contacts = new { contactEmail = "event@example.test", phone = "+380671234567", telegram = "event_owner" },
            showContactsToFriendsAndParticipants = true
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var publicEventId = await CreateEvent(owner, "Public event for contact ACL", "gathering", "Public");
        var participationId = await RequestAndApprove(participant, owner, publicEventId);
        await AssertContactsVisible(participant, ownerId);
        await AssertContactsHidden(outsider, ownerId);

        using var withdrawal = await Send(participant, HttpMethod.Delete,
            $"/api/v1/participation-requests/{participationId}", await Csrf(participant));
        Assert.Equal(HttpStatusCode.NoContent, withdrawal.StatusCode);
        await AssertContactsHidden(participant, ownerId);

        var privateEventId = await CreateEvent(owner, "Private event for contact ACL", "gathering", "Private");
        await RequestAndApprove(participant, owner, privateEventId);
        await AssertContactsHidden(participant, ownerId);

        var cancelledEventId = await CreateEvent(owner, "Cancelled event for contact ACL", "gathering", "Public");
        await RequestAndApprove(participant, owner, cancelledEventId);
        using var cancelled = await Send(owner, HttpMethod.Delete, $"/api/v1/events/{cancelledEventId}", await Csrf(owner));
        Assert.Equal(HttpStatusCode.NoContent, cancelled.StatusCode);

        await AssertContactsHidden(participant, ownerId);
    }

    [Fact]
    public async Task EventHistoryIsHiddenByDefaultAndOptInReturnsOnlyAllowedFieldsAndEvents()
    {
        using var owner = CreateClient();
        using var participant = CreateClient();
        using var pendingParticipant = CreateClient();
        using var withdrawnParticipant = CreateClient();
        var ownerId = await Register(owner, "history-owner");
        var participantId = await Register(participant, "history-approved");
        var pendingParticipantId = await Register(pendingParticipant, "history-pending");
        var withdrawnParticipantId = await Register(withdrawnParticipant, "history-withdrawn");
        await SetEventHistoryVisibility(participant, true);
        await SetEventHistoryVisibility(pendingParticipant, true);
        await SetEventHistoryVisibility(withdrawnParticipant, true);

        var ownedEventId = await CreateEvent(owner, "Організована зустріч", "gathering", "Public");
        var approvedEventId = await CreateEvent(owner, "Публічний концерт", "music", "Public");
        var privateEventId = await CreateEvent(owner, "Приватна зустріч", "gathering", "Private");
        var statusEventId = await CreateEvent(owner, "Зустріч зі змішаними заявками", "sport", "Public");
        var cancelledEventId = await CreateEvent(owner, "Скасована зустріч", "food", "Public");

        await RequestAndApprove(participant, owner, approvedEventId);
        var rejectedRequestId = await RequestParticipation(participant, statusEventId);
        await RequestAndApprove(participant, owner, privateEventId);
        await RequestParticipation(pendingParticipant, statusEventId);
        var withdrawnRequestId = await RequestParticipation(withdrawnParticipant, statusEventId);
        using var rejected = await Patch(owner, $"/api/v1/participation-requests/{rejectedRequestId}",
            new { status = "Rejected" }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, rejected.StatusCode);
        using var withdrawal = await Send(withdrawnParticipant, HttpMethod.Delete,
            $"/api/v1/participation-requests/{withdrawnRequestId}", await Csrf(withdrawnParticipant));
        Assert.Equal(HttpStatusCode.NoContent, withdrawal.StatusCode);
        await RequestAndApprove(participant, owner, cancelledEventId);
        using var cancelled = await Send(owner, HttpMethod.Delete, $"/api/v1/events/{cancelledEventId}", await Csrf(owner));
        Assert.Equal(HttpStatusCode.NoContent, cancelled.StatusCode);

        var endedAt = DateTimeOffset.UtcNow.AddDays(-2);
        var oldStartedAt = DateTimeOffset.UtcNow.AddDays(-30);
        var futureStartsAt = DateTimeOffset.UtcNow.AddDays(1);
        var olderEventIds = Enumerable.Range(0, 22).Select(_ => Guid.NewGuid()).ToArray();
        var futureEventId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var selectedEvents = await db.Events
                .Where(item => new[] { ownedEventId, approvedEventId, privateEventId, statusEventId, cancelledEventId }
                    .Contains(item.Id))
                .ToListAsync();
            foreach (var item in selectedEvents)
            {
                item.StartsAt = endedAt;
                item.EndsAt = endedAt.AddHours(1);
            }

            db.Events.AddRange(olderEventIds.Select(id => new EventRecord
            {
                Id = id,
                OrganizerId = ownerId,
                Title = $"Old public event {id:N}",
                Description = "History limit test",
                Category = "gathering",
                StartsAt = oldStartedAt,
                EndsAt = oldStartedAt.AddHours(1),
                Visibility = EventVisibility.Public,
                Status = EventStatus.Published,
                Capacity = 10,
                PublicLatitude = 50.45,
                PublicLongitude = 30.52
            }).Append(new EventRecord
            {
                Id = futureEventId,
                OrganizerId = ownerId,
                Title = "Future public event",
                Description = "Future event exclusion test",
                Category = "gathering",
                StartsAt = futureStartsAt,
                EndsAt = futureStartsAt.AddHours(1),
                Visibility = EventVisibility.Public,
                Status = EventStatus.Published,
                Capacity = 10,
                PublicLatitude = 50.45,
                PublicLongitude = 30.52
            }));
            await db.SaveChangesAsync();
        }

        var ownProfile = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.False(ownProfile.GetProperty("showEventHistoryOnProfile").GetBoolean());
        var hidden = await ReadProfile(participant, $"/api/v1/users/{ownerId}/profile");
        Assert.Equal(JsonValueKind.Null, hidden.GetProperty("eventHistory").ValueKind);

        using var enableHistory = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showEventHistoryOnProfile = true
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, enableHistory.StatusCode);
        using var ownJson = JsonDocument.Parse(await enableHistory.Content.ReadAsStringAsync());
        Assert.True(ownJson.RootElement.GetProperty("showEventHistoryOnProfile").GetBoolean());

        var publicProfile = await ReadProfile(participant, $"/api/v1/users/{ownerId}/profile");
        var items = publicProfile.GetProperty("eventHistory").EnumerateArray().ToArray();
        Assert.Equal(20, items.Length);
        Assert.Contains(items, item => item.GetProperty("eventId").GetGuid() == ownedEventId &&
            item.GetProperty("role").GetString() == "Organizer");
        Assert.Contains(items, item => item.GetProperty("eventId").GetGuid() == approvedEventId &&
            item.GetProperty("role").GetString() == "Organizer");
        Assert.DoesNotContain(items, item => new[] { privateEventId, cancelledEventId }
            .Contains(item.GetProperty("eventId").GetGuid()));
        Assert.DoesNotContain(items, item => item.GetProperty("eventId").GetGuid() == futureEventId);
        var historyTimes = items.Select(item => item.GetProperty("startsAt").GetDateTimeOffset()).ToArray();
        Assert.Equal(historyTimes.OrderByDescending(value => value), historyTimes);
        for (var index = 1; index < items.Length; index++)
        {
            var previous = items[index - 1];
            var current = items[index];
            if (previous.GetProperty("startsAt").GetDateTimeOffset() == current.GetProperty("startsAt").GetDateTimeOffset())
                Assert.True(string.CompareOrdinal(
                    previous.GetProperty("eventId").GetGuid().ToString("N"),
                    current.GetProperty("eventId").GetGuid().ToString("N")) < 0);
        }

        var approvedProfile = await ReadProfile(owner, $"/api/v1/users/{participantId}/profile");
        var participantHistory = approvedProfile.GetProperty("eventHistory").EnumerateArray().ToArray();
        Assert.Single(participantHistory);
        Assert.Contains(participantHistory, item => item.GetProperty("eventId").GetGuid() == approvedEventId &&
            item.GetProperty("role").GetString() == "Participant");
        Assert.DoesNotContain(participantHistory, item => new[] { privateEventId, statusEventId, cancelledEventId, futureEventId }
            .Contains(item.GetProperty("eventId").GetGuid()));

        var pendingProfile = await ReadProfile(owner, $"/api/v1/users/{pendingParticipantId}/profile");
        Assert.Empty(pendingProfile.GetProperty("eventHistory").EnumerateArray());
        var withdrawnProfile = await ReadProfile(owner, $"/api/v1/users/{withdrawnParticipantId}/profile");
        Assert.Empty(withdrawnProfile.GetProperty("eventHistory").EnumerateArray());

        var allowedFields = new[] { "eventId", "slug", "title", "category", "startsAt", "role" };
        foreach (var item in items)
        {
            Assert.Equal(allowedFields.Order(), item.EnumerateObject().Select(property => property.Name).Order());
            Assert.DoesNotContain(item.EnumerateObject(), property =>
                property.Name.Contains("address", StringComparison.OrdinalIgnoreCase) ||
                property.Name.Contains("latitude", StringComparison.OrdinalIgnoreCase) ||
                property.Name.Contains("longitude", StringComparison.OrdinalIgnoreCase) ||
                property.Name.Contains("participant", StringComparison.OrdinalIgnoreCase));
        }

        using var disableHistory = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showEventHistoryOnProfile = false
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, disableHistory.StatusCode);
        var hiddenAgain = await ReadProfile(participant, $"/api/v1/users/{ownerId}/profile");
        Assert.Equal(JsonValueKind.Null, hiddenAgain.GetProperty("eventHistory").ValueKind);
    }

    [Fact]
    public async Task InvalidContactsAreRejectedWithoutChangingStoredValues()
    {
        using var owner = CreateClient();
        await Register(owner, "contacts-invalid");
        var csrf = await Csrf(owner);
        var invalidContactSets = new[]
        {
            (Email: "not-an-email", Phone: "+380501234567", Telegram: "valid_user"),
            (Email: "valid@example.test", Phone: "0501234567", Telegram: "valid_user"),
            (Email: "valid@example.test", Phone: "+380501234567", Telegram: "invalid-handle")
        };
        foreach (var contacts in invalidContactSets)
        {
            using var invalid = await Patch(owner, "/api/v1/me/profile", new
            {
                displayName = "Test participant",
                interests = Array.Empty<string>(),
                showInterestsOnProfile = false,
                contacts = new
                {
                    contactEmail = contacts.Email,
                    phone = contacts.Phone,
                    telegram = contacts.Telegram
                }
            }, csrf);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        }

        var profile = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Null(profile.GetProperty("contactEmail").GetString());
        Assert.Null(profile.GetProperty("phone").GetString());
        Assert.Null(profile.GetProperty("telegram").GetString());
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<JsonElement> ReadProfile(HttpClient client, string path)
    {
        using var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.Clone();
    }

    private static async Task AssertContactsHidden(HttpClient viewer, Guid userId)
    {
        var profile = await ReadProfile(viewer, $"/api/v1/users/{userId}/profile");
        Assert.Null(profile.GetProperty("contactEmail").GetString());
        Assert.Null(profile.GetProperty("phone").GetString());
        Assert.Null(profile.GetProperty("telegram").GetString());
    }

    private static async Task AssertContactsVisible(HttpClient viewer, Guid userId,
        string email = "event@example.test", string phone = "+380671234567", string telegram = "@event_owner")
    {
        var profile = await ReadProfile(viewer, $"/api/v1/users/{userId}/profile");
        Assert.Equal(email, profile.GetProperty("contactEmail").GetString());
        Assert.Equal(phone, profile.GetProperty("phone").GetString());
        Assert.Equal(telegram, profile.GetProperty("telegram").GetString());
    }

    private static async Task<Guid> CurrentUserId(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/me");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateEvent(HttpClient organizer, string title, string category, string visibility)
    {
        var startsAt = DateTimeOffset.UtcNow.AddDays(2);
        using var response = await Post(organizer, "/api/v1/events", new
        {
            title,
            description = "Profile contacts ACL integration test",
            category,
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility,
            capacity = 10,
            latitude = 50.45,
            longitude = 30.52,
            venue = "Public venue"
        }, await Csrf(organizer));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<Guid> RequestAndApprove(HttpClient participant, HttpClient organizer, Guid eventId)
    {
        using var request = await Post(participant, $"/api/v1/events/{eventId}/participation-requests", new { }, await Csrf(participant));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var requestJson = JsonDocument.Parse(await request.Content.ReadAsStringAsync());
        var requestId = requestJson.RootElement.GetProperty("id").GetGuid();
        using var approved = await Patch(organizer, $"/api/v1/participation-requests/{requestId}",
            new { status = "Approved" }, await Csrf(organizer));
        Assert.Equal(HttpStatusCode.OK, approved.StatusCode);
        return requestId;
    }

    private static async Task<Guid> RequestParticipation(HttpClient participant, Guid eventId)
    {
        using var request = await Post(participant, $"/api/v1/events/{eventId}/participation-requests", new { }, await Csrf(participant));
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var json = JsonDocument.Parse(await request.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task SetEventHistoryVisibility(HttpClient client, bool visible)
    {
        using var response = await Patch(client, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            showEventHistoryOnProfile = visible
        }, await Csrf(client));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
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
