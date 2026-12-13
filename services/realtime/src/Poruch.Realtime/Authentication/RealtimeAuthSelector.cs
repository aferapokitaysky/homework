namespace Poruch.Realtime.Authentication;

public static class RealtimeAuthSelector
{
    public const string Scheme = "RealtimeAuth";
    public const string BearerScheme = "Bearer";
    public const string CookieScheme = "Identity.Application";
    public const string HubPath = "/hubs/events";

    public static string Select(
        string path,
        string? authorizationHeader,
        string? queryToken,
        bool hasIdentityCookie,
        bool cookieEnabled)
    {
        if (HasBearer(authorizationHeader) || CanReadQueryToken(path) && !string.IsNullOrWhiteSpace(queryToken))
        {
            return BearerScheme;
        }

        if (cookieEnabled && hasIdentityCookie)
        {
            return CookieScheme;
        }

        return BearerScheme;
    }

    public static bool CanReadQueryToken(string path)
    {
        return string.Equals(path, HubPath, StringComparison.OrdinalIgnoreCase);
    }

    private static bool HasBearer(string? value)
    {
        return value?.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) == true;
    }
}
