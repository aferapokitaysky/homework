using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace Poruch.Realtime.Membership;

public sealed class CoreMembershipClient(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration) : ICoreMembershipClient
{
    public async Task<bool> IsMemberAsync(
        Guid eventId,
        string userId,
        string? bearerToken,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(bearerToken) || string.IsNullOrWhiteSpace(userId))
        {
            return false;
        }

        var serviceToken = configuration["Core:ServiceToken"];
        if (string.IsNullOrWhiteSpace(serviceToken))
        {
            throw new InvalidOperationException("Core:ServiceToken is required for membership checks.");
        }

        var client = httpClientFactory.CreateClient("core");
        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            $"/api/v1/internal/authorization/events/{eventId:D}/chat");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearerToken);
        request.Headers.Add("X-Service-Token", serviceToken);
        using var response = await client.SendAsync(request, cancellationToken);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            return false;
        }

        if (!response.IsSuccessStatusCode)
        {
            throw new HttpRequestException(
                $"Core membership check returned HTTP {(int)response.StatusCode}.",
                null,
                response.StatusCode);
        }

        using var payload = await JsonDocument.ParseAsync(
            await response.Content.ReadAsStreamAsync(cancellationToken),
            cancellationToken: cancellationToken);
        if (!payload.RootElement.TryGetProperty("allowed", out var allowed) ||
            allowed.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
        {
            throw new HttpRequestException("Core returned an invalid membership response.");
        }

        return allowed.GetBoolean();
    }
}
