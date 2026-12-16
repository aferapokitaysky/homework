using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Poruch.CoreApi.Recommendations;

namespace Poruch.CoreApi.Tests;

public sealed class AiSemanticSearchClientTests
{
    [Fact]
    public async Task SendsOnlyCandidateIdsAndReadsSemanticMatches()
    {
        var eventId = Guid.NewGuid();
        var handler = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent($"{{\"matches\":[{{\"eventId\":\"{eventId}\",\"score\":0.82}}],\"source\":\"gemini\"}}")
        });
        using var httpClient = new HttpClient(handler);
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AI_SERVICE_URL"] = "http://ai:8000",
                ["AI_SERVICE_TOKEN"] = "test-token"
            })
            .Build();
        var client = new AiSemanticSearchClient(
            httpClient,
            configuration,
            NullLogger<AiSemanticSearchClient>.Instance);

        var results = await client.SearchAsync("настільні ігри поруч", [eventId], CancellationToken.None);

        var result = Assert.Single(results!);
        Assert.Equal(eventId, result.EventId);
        Assert.Equal(0.82, result.Score);
        using var payload = JsonDocument.Parse(handler.RequestBody!);
        Assert.Equal("настільні ігри поруч", payload.RootElement.GetProperty("query").GetString());
        Assert.Equal(eventId, Assert.Single(payload.RootElement.GetProperty("candidateEventIds").EnumerateArray()).GetGuid());
        Assert.False(payload.RootElement.TryGetProperty("events", out _));
    }

    [Fact]
    public async Task ReturnsFallbackWhenSemanticServiceIsUnavailable()
    {
        var handler = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
        using var httpClient = new HttpClient(handler);
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AI_SERVICE_URL"] = "http://ai:8000",
                ["AI_SERVICE_TOKEN"] = "test-token"
            })
            .Build();
        var client = new AiSemanticSearchClient(
            httpClient,
            configuration,
            NullLogger<AiSemanticSearchClient>.Instance);

        var results = await client.SearchAsync("музика поруч", [Guid.NewGuid()], CancellationToken.None);

        Assert.Null(results);
    }

    private sealed class RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> responseFactory)
        : HttpMessageHandler
    {
        public string? RequestBody { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            RequestBody = await request.Content!.ReadAsStringAsync(cancellationToken);
            Assert.Equal("test-token", request.Headers.GetValues("X-Service-Token").Single());
            Assert.Equal("/internal/v1/events/semantic-search", request.RequestUri!.AbsolutePath);
            return responseFactory(request);
        }
    }
}
