namespace Poruch.Realtime.Security;

public sealed class HubOriginMiddleware(RequestDelegate next, IConfiguration configuration)
{
    private readonly string[] allowedOrigins = configuration.GetSection("AllowedOrigins").Get<string[]>() ?? [];

    public async Task InvokeAsync(HttpContext context)
    {
        var path = context.Request.Path;
        var isHubRequest = path.StartsWithSegments("/hubs/events", StringComparison.OrdinalIgnoreCase);

        if (isHubRequest)
        {
            if (!context.Request.Headers.TryGetValue("Origin", out var originHeader))
            {
                var authorization = context.Request.Headers.Authorization.ToString();
                if (!authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return;
                }

                await next(context);
                return;
            }

            var origin = originHeader.ToString();

            if (!HubOriginPolicy.IsAllowed(origin, allowedOrigins))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }
        }

        await next(context);
    }
}
