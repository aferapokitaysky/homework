using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Tests;

public sealed class EventDemandApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public EventDemandApiTests(PostgresFixture fixture)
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
                    ["EventDemand:NotificationThreshold"] = "2"
                }));
        });
    }

    [Fact]
    public async Task ConcurrentEquivalentConceptsResolveToOneDemand()
    {
        using var owner = CreateClient();
        await Register(owner, "demand-duplicate-owner");
        var csrf = await GetCsrfToken(owner);
        var body = new { title = "Board games night", category = "Leisure", city = "Kremenchuk" };
        var equivalentBody = new { title = "  BOARD   GAMES NIGHT ", category = " leisure ", city = "KREMENCHUK" };
        var first = CreateDemand(owner, body, csrf);
        var second = CreateDemand(owner, equivalentBody, csrf);

        using var firstResponse = await first;
        using var secondResponse = await second;
        Assert.Contains(firstResponse.StatusCode, new[] { HttpStatusCode.Created, HttpStatusCode.OK });
        Assert.Contains(secondResponse.StatusCode, new[] { HttpStatusCode.Created, HttpStatusCode.OK });

        var firstJson = JsonDocument.Parse(await firstResponse.Content.ReadAsStringAsync());
        var secondJson = JsonDocument.Parse(await secondResponse.Content.ReadAsStringAsync());
        Assert.Equal(firstJson.RootElement.GetProperty("id").GetGuid(), secondJson.RootElement.GetProperty("id").GetGuid());
        Assert.Equal(1, new[] { firstResponse, secondResponse }
            .Count(response => response.StatusCode == HttpStatusCode.Created));

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(1, await db.EventDemands.CountAsync(item => item.TitleKey == "BOARD GAMES NIGHT"));
    }

    [Fact]
    public async Task VotesAreIdempotentAndThresholdIsWrittenToOutboxAtomically()
    {
        using var owner = CreateClient();
        using var voter = CreateClient();
        using var secondVoter = CreateClient();
        await Register(owner, "demand-threshold-owner");
        await Register(voter, "demand-threshold-voter");
        await Register(secondVoter, "demand-threshold-second-voter");
        var demandId = await CreateDemand(owner, new { title = "Techno night", category = "Music", city = "Kremenchuk" });

        using var anonymous = factory.CreateClient();
        using var anonymousVote = await Vote(anonymous, demandId, HttpMethod.Put);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousVote.StatusCode);
        using var noCsrf = await Vote(voter, demandId, HttpMethod.Put);
        Assert.Equal(HttpStatusCode.BadRequest, noCsrf.StatusCode);

        var firstCsrf = await GetCsrfToken(voter);
        var firstRequests = await Task.WhenAll(
            Vote(voter, demandId, HttpMethod.Put, firstCsrf),
            Vote(voter, demandId, HttpMethod.Put, firstCsrf));
        using var first = firstRequests[0];
        using var repeated = firstRequests[1];
        Assert.Equal(HttpStatusCode.NoContent, first.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, repeated.StatusCode);
        Assert.Equal(1, await ReadVoteCount(demandId));

        var secondCsrf = await GetCsrfToken(secondVoter);
        using var second = await Vote(secondVoter, demandId, HttpMethod.Put, secondCsrf);
        Assert.Equal(HttpStatusCode.NoContent, second.StatusCode);
        using var repeatedThresholdVote = await Vote(secondVoter, demandId, HttpMethod.Put, secondCsrf);
        Assert.Equal(HttpStatusCode.NoContent, repeatedThresholdVote.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var thresholdMessage = await db.OutboxEvents.SingleAsync(item =>
            item.AggregateId == demandId && item.EventType == "event-demand.threshold-reached");
        Assert.Null(thresholdMessage.PublishedAt);
        Assert.Equal(2, await db.EventDemandVotes.CountAsync(item => item.EventDemandId == demandId));

        using var unvote = await Vote(voter, demandId, HttpMethod.Delete, await GetCsrfToken(voter));
        using var repeatedUnvote = await Vote(voter, demandId, HttpMethod.Delete, await GetCsrfToken(voter));
        Assert.Equal(HttpStatusCode.NoContent, unvote.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, repeatedUnvote.StatusCode);
        Assert.Equal(1, await ReadVoteCount(demandId));
    }

    [Fact]
    public async Task PublicDemandListFiltersAndSortsOnlyAggregateFields()
    {
        using var owner = CreateClient();
        using var voter = CreateClient();
        using var secondVoter = CreateClient();
        await Register(owner, "demand-list-owner");
        await Register(voter, "demand-list-voter");
        await Register(secondVoter, "demand-list-second-voter");
        var popular = await CreateDemand(owner, new { title = "Open football", category = "Sport", city = "Kremenchuk" });
        var anotherCity = await CreateDemand(owner, new { title = "Open football", category = "Sport", city = "Poltava" });

        using var firstVote = await Vote(voter, popular, HttpMethod.Put, await GetCsrfToken(voter));
        using var secondVote = await Vote(secondVoter, popular, HttpMethod.Put, await GetCsrfToken(secondVoter));
        Assert.Equal(HttpStatusCode.NoContent, firstVote.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, secondVote.StatusCode);

        using var response = await factory.CreateClient().GetAsync("/api/v1/event-demands?city=kremenchuk&category=SPORT");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var demand = Assert.Single(json.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(popular, demand.GetProperty("id").GetGuid());
        Assert.Equal(2, demand.GetProperty("voteCount").GetInt32());
        Assert.False(demand.GetProperty("hasVoted").GetBoolean());
        Assert.False(demand.TryGetProperty("voters", out _));
        Assert.False(demand.TryGetProperty("userIds", out _));
        Assert.DoesNotContain(anotherCity, json.RootElement.GetProperty("items").EnumerateArray()
            .Select(item => item.GetProperty("id").GetGuid()));

        using var voterResponse = await voter.GetAsync("/api/v1/event-demands?city=kremenchuk&category=SPORT");
        Assert.Equal(HttpStatusCode.OK, voterResponse.StatusCode);
        using var voterJson = JsonDocument.Parse(await voterResponse.Content.ReadAsStringAsync());
        var voterDemand = Assert.Single(voterJson.RootElement.GetProperty("items").EnumerateArray());
        Assert.True(voterDemand.GetProperty("hasVoted").GetBoolean());
    }

    [Fact]
    public async Task InvalidDemandAndPaginationAreRejected()
    {
        using var client = CreateClient();
        using var anonymous = factory.CreateClient();
        using var anonymousCreate = await PostJson(anonymous, "/api/v1/event-demands", new
        {
            title = "Anonymous concept",
            category = "Music",
            city = "Kremenchuk"
        });
        await Register(client, "demand-validation-owner");
        using var invalid = await PostJson(client, "/api/v1/event-demands", new
        {
            title = "   ",
            category = "Music",
            city = "Kremenchuk"
        });
        using var invalidPage = await client.GetAsync("/api/v1/event-demands?page=0");

        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, invalidPage.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousCreate.StatusCode);
    }

    [Theory]
    [InlineData("  board\tgames  ", "BOARD GAMES")]
    [InlineData("ＴＥＣＨＮＯ", "TECHNO")]
    [InlineData("Київ   центр", "КИЇВ ЦЕНТР")]
    public void ConceptNormalizationFoldsCompatibilityCharactersAndWhitespace(string value, string expected)
    {
        Assert.Equal(expected, Poruch.CoreApi.Services.EventDemandConcept.Normalize(value));
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        var csrf = await GetCsrfToken(client);
        using var response = await PostJson(client, "/api/v1/auth/register", new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Demand participant"
        }, csrf);
        Assert.True(response.StatusCode == HttpStatusCode.Created,
            $"Registration failed: {response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateDemand(HttpClient client, object body)
    {
        using var response = await PostJson(client, "/api/v1/event-demands", body);
        Assert.Contains(response.StatusCode, new[] { HttpStatusCode.Created, HttpStatusCode.OK });
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<HttpResponseMessage> CreateDemand(HttpClient client, object body, string csrf) =>
        await PostJson(client, "/api/v1/event-demands", body, csrf);

    private async Task<int> ReadVoteCount(Guid demandId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.EventDemandVotes.CountAsync(item => item.EventDemandId == demandId);
    }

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

    private static async Task<HttpResponseMessage> PostJson(HttpClient client, string path, object body) =>
        await PostJson(client, path, body, await GetCsrfToken(client));

    private static async Task<HttpResponseMessage> Vote(HttpClient client, Guid demandId, HttpMethod method, string? csrf = null)
    {
        using var request = new HttpRequestMessage(method, $"/api/v1/event-demands/{demandId}/vote");
        if (csrf is not null) request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    public void Dispose() => factory.Dispose();
}
