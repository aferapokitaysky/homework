using System.Net;
using Microsoft.Extensions.Configuration;
using Poruch.Realtime.Membership;

namespace Poruch.Realtime.Tests;

public sealed class CoreMembershipClientTests
{
    [Fact]
    public async Task SendsUserBearerAndServiceTokenToTheCoreContract()
    {
        using var handler = new CaptureHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("{\"allowed\":true}")
        });
        using var httpClient = new HttpClient(handler) { BaseAddress = new Uri("http://core-api:8080") };
        var client = CreateClient(httpClient);
        var eventId = Guid.NewGuid();

        var allowed = await client.IsMemberAsync(eventId, "user-7", "user-jwt", CancellationToken.None);

        Assert.True(allowed);
        Assert.Equal(HttpMethod.Post, handler.Request!.Method);
        Assert.Equal($"/api/v1/internal/authorization/events/{eventId:D}/chat", handler.Request.RequestUri!.AbsolutePath);
        Assert.Equal("Bearer", handler.Request.Headers.Authorization!.Scheme);
        Assert.Equal("user-jwt", handler.Request.Headers.Authorization.Parameter);
        Assert.Equal("service-secret", handler.Request.Headers.GetValues("X-Service-Token").Single());
        Assert.Null(handler.Request.Content);
    }

    [Fact]
    public async Task NotFoundDeniesMembership()
    {
        using var handler = new CaptureHandler(_ => new HttpResponseMessage(HttpStatusCode.NotFound));
        using var httpClient = new HttpClient(handler) { BaseAddress = new Uri("http://core-api:8080") };
        var client = CreateClient(httpClient);

        var allowed = await client.IsMemberAsync(Guid.NewGuid(), "user-7", "user-jwt", CancellationToken.None);

        Assert.False(allowed);
    }

    [Fact]
    public async Task MissingBearerDeniesWithoutCallingCore()
    {
        using var handler = new CaptureHandler(_ => throw new InvalidOperationException("Core should not be called."));
        using var httpClient = new HttpClient(handler) { BaseAddress = new Uri("http://core-api:8080") };
        var client = CreateClient(httpClient);

        var allowed = await client.IsMemberAsync(Guid.NewGuid(), "user-7", null, CancellationToken.None);

        Assert.False(allowed);
        Assert.Null(handler.Request);
    }

    private static CoreMembershipClient CreateClient(HttpClient httpClient)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Core:ServiceToken"] = "service-secret"
            })
            .Build();

        return new CoreMembershipClient(new SingleClientFactory(httpClient), configuration);
    }

    private sealed class SingleClientFactory(HttpClient client) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => client;
    }

    private sealed class CaptureHandler(Func<HttpRequestMessage, HttpResponseMessage> responseFactory) : HttpMessageHandler
    {
        public HttpRequestMessage? Request { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Request = request;
            return Task.FromResult(responseFactory(request));
        }
    }
}
