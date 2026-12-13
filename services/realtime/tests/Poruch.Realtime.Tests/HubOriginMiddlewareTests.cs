using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Poruch.Realtime.Security;

namespace Poruch.Realtime.Tests;

public sealed class HubOriginMiddlewareTests
{
    [Theory]
    [InlineData("/hubs/events")]
    [InlineData("/hubs/events/negotiate")]
    public async Task AllowsHubRequestWithoutOriginWhenUsingBearer(string path)
    {
        var context = CreateContext(path);
        context.Request.Headers.Authorization = "Bearer native-token";

        await InvokeAsync(context);

        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
    }

    [Fact]
    public async Task RejectsCookieHubRequestWithoutOrigin()
    {
        var context = CreateContext("/hubs/events");
        context.Request.Headers.Cookie = "poruch.session=session-token";

        await InvokeAsync(context);

        Assert.Equal(StatusCodes.Status403Forbidden, context.Response.StatusCode);
    }

    [Fact]
    public async Task RejectsHubPathWithTrailingSlashWithoutOrigin()
    {
        var context = CreateContext("/hubs/events/");
        context.Request.Headers.Cookie = "poruch.session=session-token";

        await InvokeAsync(context);

        Assert.Equal(StatusCodes.Status403Forbidden, context.Response.StatusCode);
    }

    [Fact]
    public async Task RejectsHubRequestWithUnlistedOrigin()
    {
        var context = CreateContext("/hubs/events");
        context.Request.Headers.Origin = "https://attacker.test";

        await InvokeAsync(context);

        Assert.Equal(StatusCodes.Status403Forbidden, context.Response.StatusCode);
    }

    [Fact]
    public async Task AllowsHubRequestWithConfiguredOrigin()
    {
        var context = CreateContext("/hubs/events");
        context.Request.Headers.Origin = "HTTPS://PORUCH.EXAMPLE:443";

        await InvokeAsync(context);

        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
    }

    [Fact]
    public async Task DoesNotChangeOriginHandlingForOtherRoutes()
    {
        var context = CreateContext("/health/ready");
        context.Request.Headers.Origin = "https://attacker.test";

        await InvokeAsync(context);

        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
    }

    private static DefaultHttpContext CreateContext(string path)
    {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        return context;
    }

    private static Task InvokeAsync(HttpContext context)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AllowedOrigins:0"] = "https://poruch.example"
            })
            .Build();
        var middleware = new HubOriginMiddleware(_ =>
        {
            context.Response.StatusCode = StatusCodes.Status200OK;
            return Task.CompletedTask;
        }, configuration);

        return middleware.InvokeAsync(context);
    }
}
