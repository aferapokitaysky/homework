using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.AspNetCore.TestHost;
using ImageMagick;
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
        {
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token"
                }));
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IAvatarObjectStore>();
                services.AddSingleton<IAvatarObjectStore>(AvatarStore);
            });
        });
    }

    private readonly FakeAvatarObjectStore AvatarStore = new();

    [Fact]
    public async Task InterestsArePrivateUntilOwnerOptsInAndProfileContainsOnlyAllowedFields()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var ownerId = await Register(owner, "profile-owner");
        await Register(viewer, "profile-viewer");

        using var defaultProfile = await owner.GetAsync("/api/v1/me/profile");
        Assert.Equal(HttpStatusCode.OK, defaultProfile.StatusCode);
        Assert.True(defaultProfile.Headers.CacheControl?.NoStore);
        using var defaultJson = JsonDocument.Parse(await defaultProfile.Content.ReadAsStringAsync());
        Assert.False(defaultJson.RootElement.GetProperty("showInterestsOnProfile").GetBoolean());

        using var anonymous = factory.CreateClient();
        using var anonymousProfile = await anonymous.GetAsync($"/api/v1/users/{ownerId}/profile");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousProfile.StatusCode);
        using var missingProfile = await viewer.GetAsync($"/api/v1/users/{Guid.NewGuid()}/profile");
        Assert.Equal(HttpStatusCode.NotFound, missingProfile.StatusCode);

        using var hiddenResponse = await viewer.GetAsync($"/api/v1/users/{ownerId}/profile");
        Assert.Equal(HttpStatusCode.OK, hiddenResponse.StatusCode);
        Assert.True(hiddenResponse.Headers.CacheControl?.NoStore);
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

        using var emptyPatch = await Patch(owner, "/api/v1/me/profile", new { }, csrf);
        Assert.Equal(HttpStatusCode.BadRequest, emptyPatch.StatusCode);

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

        using var updateEmailOnly = await Patch(owner, "/api/v1/me/profile", new
        {
            contacts = new { contactEmail = "updated@example.test" }
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, updateEmailOnly.StatusCode);
        var updatedContacts = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Equal("updated@example.test", updatedContacts.GetProperty("contactEmail").GetString());
        Assert.Equal("+380501234567", updatedContacts.GetProperty("phone").GetString());
        Assert.Equal("@meet_user", updatedContacts.GetProperty("telegram").GetString());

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
        await AssertContactsVisible(friend, ownerId, "updated@example.test", "+380501234567", "@meet_user");

        using var removed = await Send(owner, HttpMethod.Delete, $"/api/v1/users/{friendId}/friend", await Csrf(owner));
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        await AssertContactsHidden(friend, ownerId);

        using var clearEmail = await Patch(owner, "/api/v1/me/profile", new
        {
            contacts = new { contactEmail = (string?)null }
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, clearEmail.StatusCode);
        var clearedEmail = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Null(clearedEmail.GetProperty("contactEmail").GetString());
        Assert.Equal("+380501234567", clearedEmail.GetProperty("phone").GetString());
        Assert.Equal("@meet_user", clearedEmail.GetProperty("telegram").GetString());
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

        using (var cover = new MultipartFormDataContent())
        {
            cover.Add(new ByteArrayContent(CreateImage(900, 450, MagickFormat.Png)), "file", "cover.png");
            using var upload = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/events/{ownedEventId}/cover") { Content = cover };
            upload.Headers.Add("X-CSRF-TOKEN", await Csrf(owner));
            using var response = await owner.SendAsync(upload);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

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

        using var publicProfileResponse = await participant.GetAsync($"/api/v1/users/{ownerId}/profile");
        Assert.Equal(HttpStatusCode.OK, publicProfileResponse.StatusCode);
        Assert.True(publicProfileResponse.Headers.CacheControl?.NoStore);
        using var publicProfileJson = JsonDocument.Parse(await publicProfileResponse.Content.ReadAsStringAsync());
        var publicProfile = publicProfileJson.RootElement;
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

        var allowedFields = new[] { "eventId", "slug", "title", "category", "startsAt", "role", "coverUrl", "photoUrls" };
        foreach (var item in items)
        {
            if (item.GetProperty("eventId").GetGuid() == ownedEventId)
                Assert.Equal($"/api/v1/events/{ownedEventId:D}/cover", item.GetProperty("coverUrl").GetString());
            else
                Assert.Equal(JsonValueKind.Null, item.GetProperty("coverUrl").ValueKind);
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

    [Fact]
    public async Task BioIsPlainTextLimitedTo280UnicodeCharactersAndIncludedInPublicProfile()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var userId = await Register(owner, "profile-bio");
        await Register(viewer, "profile-bio-viewer");
        var bio = string.Concat(Enumerable.Repeat("🙂", 280));

        using var valid = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = new[] { "Music" },
            showInterestsOnProfile = true,
            showEventHistoryOnProfile = true,
            bio
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);
        Assert.True(valid.Headers.CacheControl?.NoStore);
        using var validJson = JsonDocument.Parse(await valid.Content.ReadAsStringAsync());
        Assert.Equal(bio, validJson.RootElement.GetProperty("bio").GetString());
        Assert.Null(validJson.RootElement.GetProperty("avatarUrl").GetString());

        using var partialUpdate = await Patch(owner, "/api/v1/me/profile", new { bio = "A short update" }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, partialUpdate.StatusCode);
        using var partialJson = JsonDocument.Parse(await partialUpdate.Content.ReadAsStringAsync());
        Assert.Equal("Test participant", partialJson.RootElement.GetProperty("displayName").GetString());
        Assert.Equal(new[] { "Music" }, partialJson.RootElement.GetProperty("interests").EnumerateArray()
            .Select(item => item.GetString()).ToArray());
        Assert.True(partialJson.RootElement.GetProperty("showInterestsOnProfile").GetBoolean());
        Assert.True(partialJson.RootElement.GetProperty("showEventHistoryOnProfile").GetBoolean());
        Assert.Equal("A short update", partialJson.RootElement.GetProperty("bio").GetString());

        using var tooLong = await Patch(owner, "/api/v1/me/profile", new
        {
            displayName = "Test participant",
            interests = Array.Empty<string>(),
            bio = bio + "🙂"
        }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);

        var publicProfile = await ReadProfile(viewer, $"/api/v1/users/{userId}/profile");
        Assert.Equal("A short update", publicProfile.GetProperty("bio").GetString());
        Assert.Equal(JsonValueKind.Null, publicProfile.GetProperty("avatarUrl").ValueKind);

        using var clearBio = await Patch(owner, "/api/v1/me/profile", new { bio = "" }, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, clearBio.StatusCode);
        using var clearedJson = JsonDocument.Parse(await clearBio.Content.ReadAsStringAsync());
        Assert.Equal(JsonValueKind.Null, clearedJson.RootElement.GetProperty("bio").ValueKind);
    }

    [Theory]
    [InlineData("Png", "image/png", "photo.png")]
    [InlineData("Jpeg", "image/jpeg", "photo.jpg")]
    [InlineData("WebP", "image/webp", "photo.webp")]
    public async Task AvatarUploadNormalizesImageAndIsServedOnlyThroughNoStoreApiRoute(
        string formatName, string contentType, string fileName)
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        var userId = await Register(owner, "profile-avatar");
        await Register(viewer, "profile-avatar-viewer");
        var source = CreateImage(900, 450, Enum.Parse<MagickFormat>(formatName, ignoreCase: true));

        using var upload = await UploadAvatar(owner, source, $"my-location-{fileName}", contentType, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, upload.StatusCode);
        using var uploadJson = JsonDocument.Parse(await upload.Content.ReadAsStringAsync());
        var avatarUrl = uploadJson.RootElement.GetProperty("avatarUrl").GetString();
        Assert.Equal($"/api/v1/users/{userId:D}/avatar", avatarUrl);
        var stored = Assert.Single(AvatarStore.Objects);
        Assert.StartsWith($"avatars/{userId:D}/", stored.Key, StringComparison.Ordinal);
        Assert.EndsWith(".webp", stored.Key, StringComparison.Ordinal);
        Assert.DoesNotContain("my-location-photo", stored.Key, StringComparison.Ordinal);
        Assert.Equal("RIFF", System.Text.Encoding.ASCII.GetString(stored.Value, 0, 4));
        Assert.Equal("WEBP", System.Text.Encoding.ASCII.GetString(stored.Value, 8, 4));
        using (var output = new MagickImage(stored.Value))
        {
            Assert.Equal(512u, output.Width);
            Assert.Equal(256u, output.Height);
        }

        using var anonymous = factory.CreateClient();
        using var anonymousRead = await anonymous.GetAsync(avatarUrl);
        Assert.Equal(HttpStatusCode.OK, anonymousRead.StatusCode);
        Assert.Equal("no-store", anonymousRead.Headers.CacheControl?.ToString());
        Assert.Equal(stored.Value, await anonymousRead.Content.ReadAsByteArrayAsync());

        using var publicRead = await viewer.GetAsync(avatarUrl);
        Assert.Equal(HttpStatusCode.OK, publicRead.StatusCode);
        Assert.Equal("image/webp", publicRead.Content.Headers.ContentType?.MediaType);
        Assert.Equal("no-store", publicRead.Headers.CacheControl?.ToString());
        Assert.Equal(stored.Value, await publicRead.Content.ReadAsByteArrayAsync());

        using var publicProfile = await GetProfile(viewer, userId);
        using var profileJson = JsonDocument.Parse(await publicProfile.Content.ReadAsStringAsync());
        Assert.Equal(avatarUrl, profileJson.RootElement.GetProperty("avatarUrl").GetString());

        using var remove = await Send(owner, HttpMethod.Delete, "/api/v1/me/profile/avatar", await Csrf(owner));
        Assert.Equal(HttpStatusCode.NoContent, remove.StatusCode);
        Assert.Empty(AvatarStore.Objects);
        using var missing = await viewer.GetAsync(avatarUrl);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);

        var ownerProfile = await ReadProfile(owner, "/api/v1/me/profile");
        Assert.Null(ownerProfile.GetProperty("avatarUrl").GetString());
    }

    [Fact]
    public async Task AvatarUploadRejectsInvalidContentAndFilesAboveFiveMegabytes()
    {
        using var owner = CreateClient();
        await Register(owner, "profile-avatar-invalid");
        var csrf = await Csrf(owner);
        using var invalid = await UploadAvatar(owner, "not an image"u8.ToArray(), "photo.png", "image/png", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        using var oversized = await UploadAvatar(owner, new byte[5 * 1024 * 1024 + 1], "photo.png", "image/png", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, oversized.StatusCode);
        Assert.Empty(AvatarStore.Objects);
    }

    [Fact]
    public async Task EventCoverRespectsVisibilityAndOrganizerPermissions()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        await Register(owner, "cover-owner");
        await Register(viewer, "cover-viewer");
        var eventId = await CreateEvent(owner, "Private cover", "gathering", "Private");
        var path = $"/api/v1/events/{eventId}/cover";
        var source = CreateImage(900, 450, MagickFormat.Png);

        async Task<HttpResponseMessage> Upload(HttpClient client)
        {
            using var content = new MultipartFormDataContent();
            content.Add(new ByteArrayContent(source), "file", "cover.png");
            using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = content };
            request.Headers.Add("X-CSRF-TOKEN", await Csrf(client));
            return await client.SendAsync(request);
        }

        using var forbidden = await Upload(viewer);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var upload = await Upload(owner);
        Assert.Equal(HttpStatusCode.OK, upload.StatusCode);
        using var hidden = await viewer.GetAsync(path);
        Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);
        using var visible = await owner.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, visible.StatusCode);
        Assert.Equal("image/webp", visible.Content.Headers.ContentType?.MediaType);
        Assert.True(visible.Headers.CacheControl?.NoStore);
        using (var coverImage = new MagickImage(await visible.Content.ReadAsByteArrayAsync()))
        {
            Assert.Equal(900u, coverImage.Width);
            Assert.Equal(450u, coverImage.Height);
        }
        using var removal = await Send(owner, HttpMethod.Delete, path, await Csrf(owner));
        Assert.Equal(HttpStatusCode.OK, removal.StatusCode);
        using var missing = await owner.GetAsync(path);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task EventGalleryRestrictsPrivatePhotosAndManagement()
    {
        using var owner = CreateClient();
        using var viewer = CreateClient();
        await Register(owner, "gallery-owner");
        await Register(viewer, "gallery-viewer");
        var eventId = await CreateEvent(owner, "Private gallery", "gathering", "Private");
        var path = $"/api/v1/events/{eventId}/photos";
        async Task<HttpResponseMessage> Upload(HttpClient client)
        {
            using var content = new MultipartFormDataContent();
            content.Add(new ByteArrayContent(CreateImage(900, 450, MagickFormat.Png)), "file", "photo.png");
            using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = content };
            request.Headers.Add("X-CSRF-TOKEN", await Csrf(client));
            return await client.SendAsync(request);
        }
        using var forbidden = await Upload(viewer);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var uploaded = await Upload(owner);
        uploaded.EnsureSuccessStatusCode();
        var photo = Assert.Single((await uploaded.Content.ReadFromJsonAsync<string[]>())!);
        using var hiddenList = await viewer.GetAsync(path);
        using var hiddenPhoto = await viewer.GetAsync(photo);
        Assert.Equal(HttpStatusCode.NotFound, hiddenList.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, hiddenPhoto.StatusCode);
        using var visible = await owner.GetAsync(photo);
        Assert.Equal(HttpStatusCode.OK, visible.StatusCode);
        Assert.Equal("image/webp", visible.Content.Headers.ContentType?.MediaType);
        using var forbiddenDelete = await Send(viewer, HttpMethod.Delete, photo, await Csrf(viewer));
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenDelete.StatusCode);
        using var deleted = await Send(owner, HttpMethod.Delete, photo, await Csrf(owner));
        deleted.EnsureSuccessStatusCode();
        using var missing = await owner.GetAsync(photo);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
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

    private static async Task<HttpResponseMessage> UploadAvatar(
        HttpClient client, byte[] bytes, string fileName, string contentType, string token)
    {
        using var content = new MultipartFormDataContent();
        var image = new ByteArrayContent(bytes);
        image.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(contentType);
        content.Add(image, "file", fileName);
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/me/profile/avatar") { Content = content };
        request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static byte[] CreateImage(int width, int height, MagickFormat format)
    {
        using var image = new MagickImage(new MagickColor("#2A66D9"), (uint)width, (uint)height);
        return image.ToByteArray(format);
    }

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

internal sealed class FakeAvatarObjectStore : IAvatarObjectStore
{
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte[]> objects = new();

    public IReadOnlyCollection<KeyValuePair<string, byte[]>> Objects => objects.ToArray();

    public Task PutAsync(string key, byte[] content, CancellationToken cancellationToken)
    {
        objects[key] = content.ToArray();
        return Task.CompletedTask;
    }

    public Task<byte[]?> GetAsync(string key, CancellationToken cancellationToken) =>
        Task.FromResult(objects.TryGetValue(key, out var content) ? content.ToArray() : null);

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        objects.TryRemove(key, out _);
        return Task.CompletedTask;
    }
}
