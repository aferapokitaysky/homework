using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Poruch.CoreApi.Tests;

public sealed class RecommendationsRateLimitTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;

    public RecommendationsRateLimitTests(PostgresFixture fixture)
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
    public async Task RecommendationLimitIsPartitionedByAuthenticatedUser()
    {
        using var firstUser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using var secondUser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await Register(firstUser, "recommendations-first");
        await Register(secondUser, "recommendations-second");

        for (var requestNumber = 0; requestNumber < 10; requestNumber++)
        {
            using var response = await firstUser.GetAsync("/api/v1/recommendations");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        using var limitedResponse = await firstUser.GetAsync("/api/v1/recommendations");
        using var otherUserResponse = await secondUser.GetAsync("/api/v1/recommendations");

        Assert.Equal(HttpStatusCode.TooManyRequests, limitedResponse.StatusCode);
        Assert.Equal(HttpStatusCode.OK, otherUserResponse.StatusCode);
    }

    [Fact]
    public async Task AuthenticationLimitRemainsSharedByClientIp()
    {
        using var firstUser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using var secondUser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var firstEmail = await Register(firstUser, "auth-limit-first");
        var secondEmail = await Register(secondUser, "auth-limit-second");
        var firstCsrfToken = await GetCsrfToken(firstUser);
        var secondCsrfToken = await GetCsrfToken(secondUser);

        for (var requestNumber = 0; requestNumber < 4; requestNumber++)
        {
            using var firstResponse = await Login(firstUser, firstEmail, firstCsrfToken);
            using var secondResponse = await Login(secondUser, secondEmail, secondCsrfToken);
            Assert.Equal(HttpStatusCode.Unauthorized, firstResponse.StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, secondResponse.StatusCode);
        }

        using var rateLimitedResponse = await Login(firstUser, firstEmail, firstCsrfToken);

        Assert.Equal(HttpStatusCode.TooManyRequests, rateLimitedResponse.StatusCode);
    }

    public void Dispose() => factory.Dispose();

    private static async Task<string> Register(HttpClient client, string prefix)
    {
        var email = $"{prefix}-{Guid.NewGuid():N}@example.test";
        var csrfToken = await GetCsrfToken(client);
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/register")
        {
            Content = JsonContent.Create(new
            {
                email,
                password = "MvpPassword2026",
                displayName = "Rate limit test"
            })
        };
        request.Headers.Add("X-CSRF-TOKEN", csrfToken);

        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return email;
    }

    private static async Task<string> GetCsrfToken(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static async Task<HttpResponseMessage> Login(HttpClient client, string email, string csrfToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/login")
        {
            Content = JsonContent.Create(new { email, password = "IncorrectPassword" })
        };
        request.Headers.Add("X-CSRF-TOKEN", csrfToken);
        return await client.SendAsync(request);
    }
}
