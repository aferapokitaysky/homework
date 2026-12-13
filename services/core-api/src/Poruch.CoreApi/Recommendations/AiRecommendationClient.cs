using System.Net.Http.Json;
using System.Text.Json;
using Poruch.CoreApi.Contracts;

namespace Poruch.CoreApi.Recommendations;

public sealed class AiRecommendationClient(HttpClient client, IConfiguration configuration, ILogger<AiRecommendationClient> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<AiRecommendationItem>?> RankAsync(
        IReadOnlyList<string> interests,
        IReadOnlyList<AiEventCandidate> events,
        CancellationToken cancellationToken)
    {
        var baseUrl = configuration["AI_SERVICE_URL"];
        var token = configuration["AI_SERVICE_TOKEN"];
        if (string.IsNullOrWhiteSpace(baseUrl) || string.IsNullOrWhiteSpace(token)) return null;

        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var serviceUri) ||
            serviceUri.Scheme is not ("http" or "https"))
        {
            logger.LogError("AI service URL configuration is invalid");
            return null;
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(serviceUri, "/internal/v1/recommendations/rank"))
            {
                Content = JsonContent.Create(new AiRecommendationRequest(interests, events), options: JsonOptions)
            };
            request.Headers.Add("X-Service-Token", token);
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("AI recommendation service returned status {StatusCode}", (int)response.StatusCode);
                return null;
            }

            var payload = await response.Content.ReadFromJsonAsync<AiRecommendationResponse>(JsonOptions, cancellationToken);
            return payload?.Recommendations;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("AI recommendation service timed out");
            return null;
        }
        catch (HttpRequestException)
        {
            logger.LogWarning("AI recommendation service is unavailable");
            return null;
        }
        catch (JsonException)
        {
            logger.LogWarning("AI recommendation service returned an invalid response");
            return null;
        }
    }
}
