using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Logging.Abstractions;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Recommendations;

namespace Poruch.CoreApi.Tests;

public sealed class EventApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;
    private readonly SemanticSearchHandler semanticSearchHandler = new();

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
                    ["Internal:ServiceToken"] = "test-service-token",
                    ["AI_SERVICE_URL"] = "http://ai:8000",
                    ["AI_SERVICE_TOKEN"] = "test-ai-token"
                }));
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<AiSemanticSearchClient>();
                services.AddSingleton(_ => new AiSemanticSearchClient(
                    new HttpClient(semanticSearchHandler),
                    new ConfigurationBuilder()
                        .AddInMemoryCollection(new Dictionary<string, string?>
                        {
                            ["AI_SERVICE_URL"] = "http://ai:8000",
                            ["AI_SERVICE_TOKEN"] = "test-ai-token"
                        })
                        .Build(),
                    NullLogger<AiSemanticSearchClient>.Instance));
            });
        });
    }

    [Theory]
    [InlineData("Public", true)]
    [InlineData("Private", false)]
    public async Task CreatingEventWritesPrivacySafeIndexMessage(string visibility, bool isPublic)
    {
        using var organizer = CreateClient();
        await Register(organizer, $"index-create-{visibility}");
        var eventId = await CreateEvent(organizer, "Indexable event", "music", visibility, "Private venue");

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var message = await db.OutboxEvents.SingleAsync(item =>
            item.AggregateId == eventId && item.EventType == "event.created");
        using var payload = JsonDocument.Parse(message.Payload!);
        var eventPayload = payload.RootElement.GetProperty("event");

        Assert.Equal(isPublic ? "Public" : "Private", eventPayload.GetProperty("visibility").GetString());
        Assert.False(eventPayload.TryGetProperty("venue", out _));
        Assert.False(eventPayload.TryGetProperty("latitude", out _));
        Assert.False(eventPayload.TryGetProperty("longitude", out _));
        Assert.False(eventPayload.TryGetProperty("organizerId", out _));
        Assert.Equal(isPublic, eventPayload.TryGetProperty("title", out _));
        Assert.Equal(isPublic, eventPayload.TryGetProperty("description", out _));
    }

    [Fact]
    public async Task StartedEventsCanBeEditedWithoutMovingTheirStartIntoThePast()
    {
        using var organizer = CreateClient();
        await Register(organizer, "started-event-owner");
        var eventId = await CreateEvent(organizer, "Started event", "music", "Public", null);
        var now = DateTimeOffset.UtcNow;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var item = await db.Events.SingleAsync(x => x.Id == eventId);
            item.StartsAt = now.AddHours(-1);
            item.EndsAt = now.AddHours(1);
            await db.SaveChangesAsync();
        }
        var csrf = await GetCsrfToken(organizer);
        using var edit = await PatchJson(organizer, $"/api/v1/events/{eventId}", new { title = "Updated live event" }, csrf);
        Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
        using var moved = await PatchJson(organizer, $"/api/v1/events/{eventId}", new { startsAt = now.AddHours(-2) }, csrf);
        Assert.Equal(HttpStatusCode.BadRequest, moved.StatusCode);
        using var ended = await PatchJson(organizer, $"/api/v1/events/{eventId}", new { endsAt = now.AddMinutes(-1) }, csrf);
        Assert.Equal(HttpStatusCode.BadRequest, ended.StatusCode);
    }

    [Fact]
    public async Task SearchTreatsSqlWildcardsAsLiteralText()
    {
        using var organizer = CreateClient();
        await Register(organizer, "literal-search-owner");
        var startsAt = DateTimeOffset.UtcNow.AddDays(3);
        var matchingId = await CreateEvent(organizer, "100%_jazz", "music", "Public", null, startsAt);
        await CreateEvent(organizer, "100xxjazz", "music", "Public", null, startsAt);
        semanticSearchHandler.Score = 0.2;

        foreach (var suffix in new[] { "", "&semantic=true" })
        {
            using var response = await organizer.GetAsync("/api/v1/events?q=100%25_jazz" + suffix);
            response.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(matchingId, Assert.Single(json.RootElement.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        }
    }

    [Fact]
    public async Task SemanticSearchRejectsLowSimilarityAndKeepsExactMatches()
    {
        using var organizer = CreateClient();
        await Register(organizer, "semantic-threshold-owner");
        var startsAt = DateTimeOffset.UtcNow.AddDays(3);
        var matchingId = await CreateEvent(organizer, "Quiet jazz", "music", "Public", null, startsAt);
        await CreateEvent(organizer, "Football practice", "sport", "Public", null, startsAt);
        semanticSearchHandler.Score = 0.2;

        using var unrelated = await organizer.GetAsync("/api/v1/events?q=zzzznosuchevent999&semantic=true");
        unrelated.EnsureSuccessStatusCode();
        using var unrelatedJson = JsonDocument.Parse(await unrelated.Content.ReadAsStringAsync());
        Assert.Empty(unrelatedJson.RootElement.GetProperty("items").EnumerateArray());

        using var exact = await organizer.GetAsync("/api/v1/events?q=Quiet%20jazz&semantic=true");
        exact.EnsureSuccessStatusCode();
        using var exactJson = JsonDocument.Parse(await exact.Content.ReadAsStringAsync());
        Assert.Equal(matchingId, Assert.Single(exactJson.RootElement.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task SemanticSearchSendsOnlyPublicEventsWithinTimeAndMapFilters()
    {
        using var organizer = CreateClient();
        await Register(organizer, "semantic-search-owner");
        var startsAt = DateTimeOffset.UtcNow.AddDays(3);
        var allowedEventId = await CreateEvent(
            organizer, "Quiet evening", "music", "Public", null, startsAt);
        await CreateEvent(
            organizer, "Outside map", "music", "Public", null, startsAt, latitude: 49.0);
        await CreateEvent(
            organizer, "Outside date", "music", "Public", null, startsAt.AddDays(4));
        var privateEventId = await CreateEvent(
            organizer, "Private gathering", "music", "Private", null, startsAt);
        var from = Uri.EscapeDataString(startsAt.AddMinutes(-1).ToString("O"));
        var to = Uri.EscapeDataString(startsAt.AddHours(1).ToString("O"));

        using var response = await organizer.GetAsync(
            $"/api/v1/events?q=evening+plans&semantic=true&from={from}&to={to}" +
            "&minLatitude=50.4&maxLatitude=50.5&minLongitude=30.4&maxLongitude=30.6");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var payload = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var item = Assert.Single(payload.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(allowedEventId, item.GetProperty("id").GetGuid());
        using var request = JsonDocument.Parse(semanticSearchHandler.RequestBody!);
        Assert.Equal("evening plans", request.RootElement.GetProperty("query").GetString());
        var candidateIds = request.RootElement.GetProperty("candidateEventIds")
            .EnumerateArray().Select(value => value.GetGuid()).ToArray();
        Assert.Equal([allowedEventId], candidateIds);
        Assert.DoesNotContain(privateEventId, candidateIds);
    }

    [Fact]
    public async Task FailedIndexOutboxInsertRollsBackEventCreation()
    {
        using var organizer = CreateClient();
        await Register(organizer, "index-create-rollback");
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.Database.ExecuteSqlRawAsync("""
            CREATE OR REPLACE FUNCTION reject_outbox_insert() RETURNS trigger
            LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox insert rejected'; END; $$
            """);
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TRIGGER reject_outbox_insert BEFORE INSERT ON outbox_events
            FOR EACH ROW EXECUTE FUNCTION reject_outbox_insert()
            """);

        try
        {
            var csrf = await GetCsrfToken(organizer);
            using var response = await PostJson(
                organizer,
                "/api/v1/events",
                EventBody("Atomic event creation", "music", "Public", null, DateTimeOffset.UtcNow.AddDays(2)),
                csrf);
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("DROP TRIGGER IF EXISTS reject_outbox_insert ON outbox_events");
            await db.Database.ExecuteSqlRawAsync("DROP FUNCTION IF EXISTS reject_outbox_insert()");
        }

        Assert.False(await db.Events.AnyAsync(item => item.Title == "Atomic event creation"));
    }

    [Fact]
    public async Task ChangingPublicEventToPrivateWritesContentFreeIndexTombstone()
    {
        using var organizer = CreateClient();
        await Register(organizer, "index-private-update");
        var eventId = await CreateEvent(organizer, "Public title", "music", "Public", "Private venue");
        var csrf = await GetCsrfToken(organizer);

        using var update = await PatchJson(organizer, $"/api/v1/events/{eventId}", new
        {
            title = "Secret title",
            description = "Secret description",
            visibility = "Private"
        }, csrf);

        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var message = await db.OutboxEvents.SingleAsync(item =>
            item.AggregateId == eventId && item.EventType == "event.updated");
        using var payload = JsonDocument.Parse(message.Payload!);
        var eventPayload = payload.RootElement.GetProperty("event");

        Assert.Equal("Private", eventPayload.GetProperty("visibility").GetString());
        Assert.Single(eventPayload.EnumerateObject());
        Assert.DoesNotContain("Secret", message.Payload, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ChangingPrivateEventToPublicWritesIndexableDocument()
    {
        using var organizer = CreateClient();
        await Register(organizer, "index-public-update");
        var eventId = await CreateEvent(organizer, "Private title", "music", "Private", null);
        var csrf = await GetCsrfToken(organizer);

        using var update = await PatchJson(organizer, $"/api/v1/events/{eventId}", new
        {
            title = "Public title",
            visibility = "Public"
        }, csrf);

        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var message = await db.OutboxEvents.SingleAsync(item =>
            item.AggregateId == eventId && item.EventType == "event.updated");
        using var payload = JsonDocument.Parse(message.Payload!);
        var eventPayload = payload.RootElement.GetProperty("event");

        Assert.Equal("Public", eventPayload.GetProperty("visibility").GetString());
        Assert.Equal("Public title", eventPayload.GetProperty("title").GetString());
        Assert.Equal("music", eventPayload.GetProperty("category").GetString());
        Assert.True(eventPayload.TryGetProperty("startsAt", out _));
    }

    [Fact]
    public async Task CancelledEventsCannotBeEditedOrReindexed()
    {
        using var organizer = CreateClient();
        await Register(organizer, "index-cancelled-update");
        var eventId = await CreateEvent(organizer, "Cancelled event", "music", "Public", null);
        var csrf = await GetCsrfToken(organizer);

        using var cancellation = await Delete(organizer, $"/api/v1/events/{eventId}", csrf);
        using var update = await PatchJson(organizer, $"/api/v1/events/{eventId}", new
        {
            title = "Changed after cancellation"
        }, csrf);

        Assert.Equal(HttpStatusCode.NoContent, cancellation.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, update.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.OutboxEvents.AnyAsync(item =>
            item.AggregateId == eventId && item.EventType == "event.updated"));
    }

    [Fact]
    public async Task CancellingEventCreatesOneOutboxMessageEvenWhenRequestRepeats()
    {
        using var organizer = CreateClient();
        await Register(organizer, "outbox-owner");
        var eventId = await CreateEvent(organizer, "Outbox event", "music", "Public", "Private venue");
        var csrf = await GetCsrfToken(organizer);

        using var firstCancellation = await Delete(organizer, $"/api/v1/events/{eventId}", csrf);
        Assert.Equal(HttpStatusCode.NoContent, firstCancellation.StatusCode);
        using var repeatedCancellation = await Delete(organizer, $"/api/v1/events/{eventId}", csrf);
        Assert.Equal(HttpStatusCode.NoContent, repeatedCancellation.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var item = await db.Events.SingleAsync(eventRecord => eventRecord.Id == eventId);
        var message = await db.OutboxEvents.SingleAsync(outboxEvent =>
            outboxEvent.AggregateId == eventId && outboxEvent.EventType == "event.cancelled");

        Assert.Equal(EventStatus.Cancelled, item.Status);
        Assert.Equal("event.cancelled", message.EventType);
        Assert.NotEqual(Guid.Empty, message.Id);
        Assert.Null(message.PublishedAt);
    }

    [Fact]
    public async Task FailedOutboxInsertRollsBackEventCancellation()
    {
        using var organizer = CreateClient();
        await Register(organizer, "outbox-rollback-owner");
        var eventId = await CreateEvent(organizer, "Rollback event", "music", "Public", null);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.Database.ExecuteSqlRawAsync("""
            CREATE OR REPLACE FUNCTION reject_outbox_insert() RETURNS trigger
            LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox insert rejected'; END; $$
            """);
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TRIGGER reject_outbox_insert BEFORE INSERT ON outbox_events
            FOR EACH ROW EXECUTE FUNCTION reject_outbox_insert()
            """);

        try
        {
            var csrf = await GetCsrfToken(organizer);
            using var response = await Delete(organizer, $"/api/v1/events/{eventId}", csrf);
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("DROP TRIGGER IF EXISTS reject_outbox_insert ON outbox_events");
            await db.Database.ExecuteSqlRawAsync("DROP FUNCTION IF EXISTS reject_outbox_insert()");
        }

        var item = await db.Events.AsNoTracking().SingleAsync(eventRecord => eventRecord.Id == eventId);
        Assert.Equal(EventStatus.Published, item.Status);
        Assert.False(await db.OutboxEvents.AnyAsync(outboxEvent =>
            outboxEvent.AggregateId == eventId && outboxEvent.EventType == "event.cancelled"));
    }

    [Fact]
    public async Task ModeratingParticipationWritesRecipientDecisionToOutbox()
    {
        using var organizer = CreateClient();
        using var approvedParticipant = CreateClient();
        using var rejectedParticipant = CreateClient();
        await Register(organizer, "decision-owner");
        var approvedUserId = await Register(approvedParticipant, "decision-approved");
        var rejectedUserId = await Register(rejectedParticipant, "decision-rejected");
        var approvedEventId = await CreateEvent(organizer, "Approved request", "music", "Public", null);
        var rejectedEventId = await CreateEvent(organizer, "Rejected request", "music", "Public", null);

        using var approvedRequestResponse = await PostJson(
            approvedParticipant,
            $"/api/v1/events/{approvedEventId}/participation-requests",
            new { });
        using var rejectedRequestResponse = await PostJson(
            rejectedParticipant,
            $"/api/v1/events/{rejectedEventId}/participation-requests",
            new { });
        Assert.Equal(HttpStatusCode.Created, approvedRequestResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Created, rejectedRequestResponse.StatusCode);
        using var approvedRequestJson = JsonDocument.Parse(await approvedRequestResponse.Content.ReadAsStringAsync());
        using var rejectedRequestJson = JsonDocument.Parse(await rejectedRequestResponse.Content.ReadAsStringAsync());
        var approvedRequestId = approvedRequestJson.RootElement.GetProperty("id").GetGuid();
        var rejectedRequestId = rejectedRequestJson.RootElement.GetProperty("id").GetGuid();
        var csrf = await GetCsrfToken(organizer);

        using var approvedResponse = await PatchJson(
            organizer,
            $"/api/v1/participation-requests/{approvedRequestId}",
            new { status = "Approved" },
            csrf);
        using var rejectedResponse = await PatchJson(
            organizer,
            $"/api/v1/participation-requests/{rejectedRequestId}",
            new { status = "Rejected" },
            csrf);
        Assert.Equal(HttpStatusCode.OK, approvedResponse.StatusCode);
        Assert.Equal(HttpStatusCode.OK, rejectedResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var messages = await database.OutboxEvents
            .Where(item => item.EventType.StartsWith("membership."))
            .ToListAsync();

        var approved = Assert.Single(messages, item => item.AggregateId == approvedRequestId);
        Assert.Equal("membership.approved", approved.EventType);
        Assert.Equal(approvedUserId, approved.RecipientUserId);
        using var approvedPayload = JsonDocument.Parse(approved.Payload!);
        Assert.Equal(approvedEventId, approvedPayload.RootElement.GetProperty("eventId").GetGuid());
        Assert.Null(approved.PublishedAt);

        var rejected = Assert.Single(messages, item => item.AggregateId == rejectedRequestId);
        Assert.Equal("membership.rejected", rejected.EventType);
        Assert.Equal(rejectedUserId, rejected.RecipientUserId);
        using var rejectedPayload = JsonDocument.Parse(rejected.Payload!);
        Assert.Equal(rejectedEventId, rejectedPayload.RootElement.GetProperty("eventId").GetGuid());
        Assert.Null(rejected.PublishedAt);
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

        using var pendingResponse = await organizer.GetAsync(
            $"/api/v1/events/{eventId}/participation-requests?page=1&pageSize=1&pendingOnly=true");
        Assert.Equal(HttpStatusCode.OK, pendingResponse.StatusCode);
        using var pendingJson = JsonDocument.Parse(await pendingResponse.Content.ReadAsStringAsync());
        Assert.Equal(1, pendingJson.RootElement.GetProperty("total").GetInt32());
        var pending = Assert.Single(pendingJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(secondParticipantId, pending.GetProperty("userId").GetGuid());
        Assert.Equal("Pending", pending.GetProperty("status").GetString());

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
    public async Task EventCapacityCannotBeReducedBelowApprovedParticipants()
    {
        using var organizer = CreateClient();
        using var firstParticipant = CreateClient();
        using var secondParticipant = CreateClient();
        await Register(organizer, "capacity-update-owner");
        await Register(firstParticipant, "capacity-update-first");
        await Register(secondParticipant, "capacity-update-second");
        var eventId = await CreateEvent(
            organizer, "Capacity update event", "gathering", "Public", null, capacity: 2);

        foreach (var participant in new[] { firstParticipant, secondParticipant })
        {
            using var created = await PostJson(participant,
                $"/api/v1/events/{eventId}/participation-requests", new { });
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
            var requestId = createdJson.RootElement.GetProperty("id").GetGuid();
            using var approval = await PatchJson(organizer,
                $"/api/v1/participation-requests/{requestId}",
                new { status = "Approved" }, await GetCsrfToken(organizer));
            Assert.Equal(HttpStatusCode.OK, approval.StatusCode);
        }

        using var update = await PatchJson(organizer,
            $"/api/v1/events/{eventId}", new { capacity = 1 }, await GetCsrfToken(organizer));
        Assert.Equal(HttpStatusCode.Conflict, update.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var item = await db.Events.AsNoTracking().SingleAsync(eventRecord => eventRecord.Id == eventId);
        var approvedCount = await db.ParticipationRequests.CountAsync(participation =>
            participation.EventId == eventId && participation.Status == ParticipationStatus.Approved);
        Assert.Equal(2, item.Capacity);
        Assert.Equal(2, approvedCount);
    }

    [Fact]
    public async Task ParticipantCanWithdrawPendingRequestAndApplyAgain()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "withdraw-owner");
        await Register(participant, "withdraw-participant");
        var eventId = await CreateEvent(organizer, "Withdrawable event", "gathering", "Public", null);

        using var created = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var requestId = createdJson.RootElement.GetProperty("id").GetGuid();

        var csrf = await GetCsrfToken(participant);
        using var withdrawal = await Delete(participant, $"/api/v1/participation-requests/{requestId}", csrf);
        Assert.Equal(HttpStatusCode.NoContent, withdrawal.StatusCode);

        using var requests = await organizer.GetAsync($"/api/v1/events/{eventId}/participation-requests");
        Assert.Equal(HttpStatusCode.OK, requests.StatusCode);
        using var requestsJson = JsonDocument.Parse(await requests.Content.ReadAsStringAsync());
        var withdrawnRequest = Assert.Single(requestsJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal("Withdrawn", withdrawnRequest.GetProperty("status").GetString());

        using var retry = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, retry.StatusCode);
        using var retryJson = JsonDocument.Parse(await retry.Content.ReadAsStringAsync());
        Assert.Equal(requestId, retryJson.RootElement.GetProperty("id").GetGuid());
        Assert.Equal("Pending", retryJson.RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task ConcurrentDuplicateParticipationRequestsReturnCreatedAndConflict()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        var participantId = await Register(participant, "concurrent-request-participant");
        await Register(organizer, "concurrent-request-owner");
        var eventId = await CreateEvent(organizer, "Concurrent request event", "gathering", "Public", null);
        var csrf = await GetCsrfToken(participant);

        var responses = await Task.WhenAll(
            PostJson(participant, $"/api/v1/events/{eventId}/participation-requests", new { }, csrf),
            PostJson(participant, $"/api/v1/events/{eventId}/participation-requests", new { }, csrf));

        try
        {
            Assert.Equal(1, responses.Count(response => response.StatusCode == HttpStatusCode.Created));
            Assert.Equal(1, responses.Count(response => response.StatusCode == HttpStatusCode.Conflict));
            Assert.All(responses, response => Assert.Contains(
                response.StatusCode,
                new[] { HttpStatusCode.Created, HttpStatusCode.Conflict }));
        }
        finally
        {
            foreach (var response in responses) response.Dispose();
        }

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var request = await db.ParticipationRequests.SingleAsync(item =>
            item.EventId == eventId && item.UserId == participantId);
        Assert.Equal(ParticipationStatus.Pending, request.Status);
    }

    [Fact]
    public async Task ParticipantCannotDiscoverOrWithdrawAnotherUsersRequest()
    {
        using var organizer = CreateClient();
        using var owner = CreateClient();
        using var otherUser = CreateClient();
        await Register(organizer, "foreign-owner");
        await Register(owner, "foreign-request-owner");
        await Register(otherUser, "foreign-request-other");
        var eventId = await CreateEvent(organizer, "Foreign request event", "gathering", "Public", null);
        using var created = await PostJson(owner,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var requestId = createdJson.RootElement.GetProperty("id").GetGuid();

        var csrf = await GetCsrfToken(otherUser);
        using var withdrawal = await Delete(otherUser, $"/api/v1/participation-requests/{requestId}", csrf);
        Assert.Equal(HttpStatusCode.NotFound, withdrawal.StatusCode);

        using var requests = await organizer.GetAsync($"/api/v1/events/{eventId}/participation-requests");
        using var requestsJson = JsonDocument.Parse(await requests.Content.ReadAsStringAsync());
        Assert.Equal("Pending", Assert.Single(requestsJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("status").GetString());
    }

    [Fact]
    public async Task ApprovedParticipantCanWithdrawAndCreatesRevocationOutboxEvent()
    {
        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "approved-withdraw-owner");
        var participantId = await Register(participant, "approved-withdraw-participant");
        var eventId = await CreateEvent(organizer, "Approved event", "gathering", "Public", null);
        using var created = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var requestId = createdJson.RootElement.GetProperty("id").GetGuid();

        var organizerCsrf = await GetCsrfToken(organizer);
        using var approval = await PatchJson(organizer,
            $"/api/v1/participation-requests/{requestId}", new { status = "Approved" }, organizerCsrf);
        Assert.Equal(HttpStatusCode.OK, approval.StatusCode);

        var participantCsrf = await GetCsrfToken(participant);
        using var tokenResponse = await PostJson(participant, "/api/v1/auth/realtime-token", new { }, participantCsrf);
        Assert.Equal(HttpStatusCode.OK, tokenResponse.StatusCode);
        using var tokenJson = JsonDocument.Parse(await tokenResponse.Content.ReadAsStringAsync());
        var accessToken = tokenJson.RootElement.GetProperty("accessToken").GetString();
        using var withdrawal = await Delete(participant,
            $"/api/v1/participation-requests/{requestId}", participantCsrf);
        Assert.Equal(HttpStatusCode.NoContent, withdrawal.StatusCode);
        using var repeatedWithdrawal = await Delete(participant,
            $"/api/v1/participation-requests/{requestId}", participantCsrf);
        Assert.Equal(HttpStatusCode.Conflict, repeatedWithdrawal.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var participation = await database.ParticipationRequests
            .SingleAsync(item => item.Id == requestId);
        var outboxEvent = await database.OutboxEvents
            .SingleAsync(item => item.EventType == "membership.revoked" && item.RecipientUserId == participantId);
        var approvedCount = await database.ParticipationRequests.CountAsync(item =>
            item.EventId == eventId && item.Status == ParticipationStatus.Approved);
        using var membershipRequest = new HttpRequestMessage(
            HttpMethod.Post,
            $"/api/v1/internal/authorization/events/{eventId}/chat");
        membershipRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue(
            "Bearer",
            accessToken);
        membershipRequest.Headers.Add("X-Service-Token", "test-service-token");
        using var membershipResponse = await organizer.SendAsync(membershipRequest);
        using var membershipJson = JsonDocument.Parse(await membershipResponse.Content.ReadAsStringAsync());

        Assert.Equal(ParticipationStatus.Withdrawn, participation.Status);
        Assert.Equal(eventId, outboxEvent.AggregateId);
        Assert.Null(outboxEvent.PublishedAt);
        Assert.Equal(0, approvedCount);
        Assert.Equal(HttpStatusCode.OK, membershipResponse.StatusCode);
        Assert.False(membershipJson.RootElement.GetProperty("allowed").GetBoolean());
    }

    [Fact]
    public async Task WithdrawalRequiresAuthenticationAndAntiforgeryToken()
    {
        var anonymous = factory.CreateClient();
        using var anonymousResponse = await Delete(anonymous,
            $"/api/v1/participation-requests/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        using var organizer = CreateClient();
        using var participant = CreateClient();
        await Register(organizer, "csrf-withdraw-owner");
        await Register(participant, "csrf-withdraw-participant");
        var eventId = await CreateEvent(organizer, "CSRF event", "gathering", "Public", null);
        using var created = await PostJson(participant,
            $"/api/v1/events/{eventId}/participation-requests", new { });
        using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
        var requestId = createdJson.RootElement.GetProperty("id").GetGuid();

        using var missingToken = await Delete(participant, $"/api/v1/participation-requests/{requestId}");
        Assert.Equal(HttpStatusCode.BadRequest, missingToken.StatusCode);
    }

    [Fact]
    public async Task EventSortingAppliesBeforePaginationAndRejectsInvalidOptions()
    {
        using var organizer = CreateClient();
        await Register(organizer, "sort-owner");
        var start = DateTimeOffset.UtcNow.AddDays(5);
        var early = await CreateEvent(organizer, "Sort early", "music", "Public", null, start);
        var late = await CreateEvent(organizer, "Sort late", "music", "Public", null, start.AddDays(1));
        using var response = await organizer.GetAsync("/api/v1/events?q=Sort&pageSize=1&sort=latest");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(late, Assert.Single(json.RootElement.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        using var second = await organizer.GetAsync("/api/v1/events?q=Sort&pageSize=1&sort=latest&page=2");
        using var secondJson = JsonDocument.Parse(await second.Content.ReadAsStringAsync());
        Assert.Equal(early, Assert.Single(secondJson.RootElement.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        using var invalid = await organizer.GetAsync("/api/v1/events?sort=invalid");
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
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
    public async Task SavedEventsRequireAuthenticationAndCsrfAndSupportIdempotentLifecycle()
    {
        using var anonymous = factory.CreateClient();
        var eventId = Guid.NewGuid();
        using var anonymousSave = await SendSavedEventRequest(anonymous, HttpMethod.Put, eventId);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousSave.StatusCode);
        using var anonymousRemove = await SendSavedEventRequest(anonymous, HttpMethod.Delete, eventId);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousRemove.StatusCode);
        using var anonymousSavedList = await anonymous.GetAsync("/api/v1/events?scope=saved");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousSavedList.StatusCode);

        using var owner = CreateClient();
        await Register(owner, "saved-event-owner");
        eventId = await CreateEvent(owner, "Saved event lifecycle", "music", "Public", null);

        using var missingCsrf = await SendSavedEventRequest(owner, HttpMethod.Put, eventId);
        Assert.Equal(HttpStatusCode.BadRequest, missingCsrf.StatusCode);

        var csrf = await GetCsrfToken(owner);
        using var save = await SendSavedEventRequest(owner, HttpMethod.Put, eventId, csrf);
        Assert.Equal(HttpStatusCode.NoContent, save.StatusCode);

        csrf = await GetCsrfToken(owner);
        using var repeatedSave = await SendSavedEventRequest(owner, HttpMethod.Put, eventId, csrf);
        Assert.Equal(HttpStatusCode.NoContent, repeatedSave.StatusCode);

        using var savedList = await owner.GetAsync("/api/v1/events?scope=saved");
        Assert.Equal(HttpStatusCode.OK, savedList.StatusCode);
        using var savedListJson = JsonDocument.Parse(await savedList.Content.ReadAsStringAsync());
        var savedEvent = Assert.Single(savedListJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(eventId, savedEvent.GetProperty("id").GetGuid());
        Assert.True(savedEvent.GetProperty("isSaved").GetBoolean());

        using var missingDeleteCsrf = await SendSavedEventRequest(owner, HttpMethod.Delete, eventId);
        Assert.Equal(HttpStatusCode.BadRequest, missingDeleteCsrf.StatusCode);

        csrf = await GetCsrfToken(owner);
        using var remove = await SendSavedEventRequest(owner, HttpMethod.Delete, eventId, csrf);
        Assert.Equal(HttpStatusCode.NoContent, remove.StatusCode);

        using var emptySavedList = await owner.GetAsync("/api/v1/events?scope=saved");
        Assert.Equal(HttpStatusCode.OK, emptySavedList.StatusCode);
        using var emptySavedListJson = JsonDocument.Parse(await emptySavedList.Content.ReadAsStringAsync());
        Assert.Empty(emptySavedListJson.RootElement.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task PendingParticipantCannotViewOrSavePrivateEvent()
    {
        using var organizer = CreateClient();
        using var applicant = CreateClient();
        await Register(organizer, "private-save-owner");
        await Register(applicant, "private-save-applicant");
        var eventId = await CreateEvent(organizer, "Private event save access", "gathering", "Private", "Private address");

        using var request = await PostJson(applicant, $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);

        using var eventResponse = await applicant.GetAsync($"/api/v1/events/{eventId}");
        using var saveResponse = await SendSavedEventRequest(
            applicant, HttpMethod.Put, eventId, await GetCsrfToken(applicant));
        using var savedList = await applicant.GetAsync("/api/v1/events?scope=saved");
        Assert.Equal(HttpStatusCode.OK, savedList.StatusCode);
        using var savedListJson = JsonDocument.Parse(await savedList.Content.ReadAsStringAsync());

        var violations = new List<string>();
        if (eventResponse.StatusCode != HttpStatusCode.NotFound)
            violations.Add($"Pending participant GET returned {(int)eventResponse.StatusCode}, expected 404.");
        if (saveResponse.StatusCode != HttpStatusCode.NotFound)
            violations.Add($"Pending participant PUT returned {(int)saveResponse.StatusCode}, expected 404.");
        if (savedListJson.RootElement.GetProperty("items").GetArrayLength() != 0)
            violations.Add("The private event appeared in scope=saved for a pending participant.");

        Assert.True(violations.Count == 0, string.Join(" ", violations));
    }

    [Fact]
    public async Task OrganizerAndApprovedParticipantCanSavePrivateEvent()
    {
        using var organizer = CreateClient();
        using var applicant = CreateClient();
        await Register(organizer, "private-save-approved-owner");
        await Register(applicant, "private-save-approved-applicant");
        var eventId = await CreateEvent(organizer, "Approved private event", "gathering", "Private", null);

        using var request = await PostJson(applicant, $"/api/v1/events/{eventId}/participation-requests", new { });
        Assert.Equal(HttpStatusCode.Created, request.StatusCode);
        using var requestJson = JsonDocument.Parse(await request.Content.ReadAsStringAsync());
        var requestId = requestJson.RootElement.GetProperty("id").GetGuid();

        var csrf = await GetCsrfToken(organizer);
        using var approval = await PatchJson(organizer,
            $"/api/v1/participation-requests/{requestId}", new { status = "Approved" }, csrf);
        Assert.Equal(HttpStatusCode.OK, approval.StatusCode);

        csrf = await GetCsrfToken(applicant);
        using var approvedSave = await SendSavedEventRequest(applicant, HttpMethod.Put, eventId, csrf);
        Assert.Equal(HttpStatusCode.NoContent, approvedSave.StatusCode);

        csrf = await GetCsrfToken(organizer);
        using var organizerSave = await SendSavedEventRequest(organizer, HttpMethod.Put, eventId, csrf);
        Assert.Equal(HttpStatusCode.NoContent, organizerSave.StatusCode);

        using var applicantSavedList = await applicant.GetAsync("/api/v1/events?scope=saved");
        Assert.Equal(HttpStatusCode.OK, applicantSavedList.StatusCode);
        using var applicantSavedJson = JsonDocument.Parse(await applicantSavedList.Content.ReadAsStringAsync());
        var applicantSavedEvent = Assert.Single(applicantSavedJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(eventId, applicantSavedEvent.GetProperty("id").GetGuid());
        Assert.True(applicantSavedEvent.GetProperty("isSaved").GetBoolean());
    }

    [Fact]
    public async Task PrivateEventIsHiddenUntilParticipationIsApproved()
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
        Assert.Equal(HttpStatusCode.NotFound, applicantEvent.StatusCode);

        using var applicantMine = await applicant.GetAsync("/api/v1/events?scope=mine");
        Assert.Equal(HttpStatusCode.OK, applicantMine.StatusCode);
        using var applicantMineJson = JsonDocument.Parse(await applicantMine.Content.ReadAsStringAsync());
        Assert.Empty(applicantMineJson.RootElement.GetProperty("items").EnumerateArray());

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

    [Fact]
    public async Task EventCreationRateLimitIsPerAccountAndDoesNotBlockEventReadsOrUpdates()
    {
        using var organizer = CreateClient();
        using var otherOrganizer = CreateClient();
        await Register(organizer, "event-rate-limit-owner");
        await Register(otherOrganizer, "event-rate-limit-other-owner");
        var csrf = await GetCsrfToken(organizer);
        var otherCsrf = await GetCsrfToken(otherOrganizer);
        var startsAt = DateTimeOffset.UtcNow.AddDays(2);
        Guid firstEventId = Guid.Empty;

        for (var index = 0; index < 5; index++)
        {
            using var response = await PostJson(organizer, "/api/v1/events", EventBody(
                $"Rate limited event {index}", "gathering", "Public", null, startsAt.AddDays(index)), csrf);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            if (index == 0)
            {
                using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                firstEventId = json.RootElement.GetProperty("id").GetGuid();
            }
        }

        using var rejectedCreation = await PostJson(organizer, "/api/v1/events", EventBody(
            "Rate limited event overflow", "gathering", "Public", null, startsAt.AddDays(5)), csrf);
        Assert.Equal(HttpStatusCode.TooManyRequests, rejectedCreation.StatusCode);

        using var otherAccountCreation = await PostJson(otherOrganizer, "/api/v1/events", EventBody(
            "Event from another account", "gathering", "Public", null, startsAt.AddDays(6)), otherCsrf);
        Assert.Equal(HttpStatusCode.Created, otherAccountCreation.StatusCode);

        using var eventList = await organizer.GetAsync("/api/v1/events");
        Assert.Equal(HttpStatusCode.OK, eventList.StatusCode);

        using var eventUpdate = await PatchJson(organizer, $"/api/v1/events/{firstEventId}",
            new { title = "Updated after creation limit" }, csrf);
        Assert.Equal(HttpStatusCode.OK, eventUpdate.StatusCode);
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
        DateTimeOffset? startsAt = null,
        int capacity = 20,
        double latitude = 50.45,
        double longitude = 30.52)
    {
        var csrf = await GetCsrfToken(client);
        using var response = await PostJson(client, "/api/v1/events",
            EventBody(title, category, visibility, venue, startsAt ?? DateTimeOffset.UtcNow.AddDays(2), capacity,
                latitude, longitude), csrf);
        Assert.True(response.StatusCode == HttpStatusCode.Created,
            $"Event creation failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static object EventBody(
        string title,
        string category,
        string visibility,
        string? venue,
        DateTimeOffset startsAt,
        int capacity = 20,
        double latitude = 50.45,
        double longitude = 30.52) => new
        {
            title,
            description = "Event API integration test",
            category,
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility,
            capacity,
            latitude,
            longitude,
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

    private static async Task<HttpResponseMessage> SendSavedEventRequest(
        HttpClient client,
        HttpMethod method,
        Guid eventId,
        string? token = null)
    {
        using var request = new HttpRequestMessage(method, $"/api/v1/events/{eventId}/saved");
        if (token is not null) request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> Delete(HttpClient client, string path, string? token = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, path);
        if (token is not null) request.Headers.Add("X-CSRF-TOKEN", token);
        return await client.SendAsync(request);
    }

    public void Dispose() => factory.Dispose();

    private sealed class SemanticSearchHandler : HttpMessageHandler
    {
        public string? RequestBody { get; private set; }
        public double Score { get; set; } = 0.9;

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            Assert.Equal("test-ai-token", request.Headers.GetValues("X-Service-Token").Single());
            RequestBody = await request.Content!.ReadAsStringAsync(cancellationToken);
            using var body = JsonDocument.Parse(RequestBody);
            var matches = body.RootElement.GetProperty("candidateEventIds")
                .EnumerateArray()
                .Select(value => new { eventId = value.GetGuid(), score = Score })
                .ToArray();
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { matches, source = "gemini" })
            };
        }
    }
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
