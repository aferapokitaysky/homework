using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Recommendations;

namespace Poruch.CoreApi.Tests;

public sealed class AiRecommendationClientTests
{
    [Fact]
    public async Task SendsPythonRequestContractAndReadsRankedEventsResponse()
    {
        var handler = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""
                {"rankedEvents":[{"eventId":"38123456-7890-1234-5678-901234567890","score":0.9,"reason":"Збіг"}],"source":"gemini"}
                """)
        });
        using var httpClient = new HttpClient(handler);
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AI_SERVICE_URL"] = "http://ai:8000",
                ["AI_SERVICE_TOKEN"] = "test-token"
            })
            .Build();
        var client = new AiRecommendationClient(httpClient, configuration, NullLogger<AiRecommendationClient>.Instance);
        var eventId = Guid.Parse("38123456-7890-1234-5678-901234567890");

        var result = await client.RankAsync([], [new AiEventCandidate(
            eventId, "Концерт", "", "music", DateTimeOffset.Parse("2026-12-14T10:00:00Z"), null)],
            CancellationToken.None);

        var rankedEvent = Assert.Single(result!);
        Assert.Equal(eventId, rankedEvent.EventId);
        Assert.Equal(0.9, rankedEvent.Score);

        using var payload = JsonDocument.Parse(handler.RequestBody!);
        var root = payload.RootElement;
        Assert.False(root.TryGetProperty("events", out _));
        Assert.Empty(root.GetProperty("interests").EnumerateArray());
        var candidate = Assert.Single(root.GetProperty("candidates").EnumerateArray());
        Assert.Equal(eventId, candidate.GetProperty("eventId").GetGuid());
        Assert.True(candidate.GetProperty("distanceKm").ValueKind == JsonValueKind.Null);
    }

    private sealed class RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> responseFactory) : HttpMessageHandler
    {
        public string? RequestBody { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            RequestBody = await request.Content!.ReadAsStringAsync(cancellationToken);
            Assert.Equal("test-token", request.Headers.GetValues("X-Service-Token").Single());
            Assert.Equal("/internal/v1/recommendations/rank", request.RequestUri!.AbsolutePath);
            return responseFactory(request);
        }
    }
}
