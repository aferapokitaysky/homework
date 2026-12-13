namespace Poruch.Realtime.Security;

public static class HubOriginPolicy
{
    public static bool IsAllowed(string? origin, IEnumerable<string> allowedOrigins)
    {
        if (origin is null)
        {
            return true;
        }

        if (!TryNormalizeOrigin(origin, out var normalizedOrigin))
        {
            return false;
        }

        return allowedOrigins.Any(allowedOrigin =>
            TryNormalizeOrigin(allowedOrigin, out var normalizedAllowedOrigin) &&
            normalizedOrigin == normalizedAllowedOrigin);
    }

    private static bool TryNormalizeOrigin(string value, out string normalizedOrigin)
    {
        normalizedOrigin = string.Empty;
        var authorityStart = value.IndexOf("://", StringComparison.Ordinal) + 3;

        if (value != value.Trim() || value.Any(char.IsWhiteSpace) ||
            authorityStart < 3 || value[authorityStart..].IndexOfAny(['/', '?', '#']) >= 0 ||
            !Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) ||
            string.IsNullOrWhiteSpace(uri.Host) ||
            uri.Host.Contains('*') ||
            !string.IsNullOrEmpty(uri.UserInfo) ||
            uri.AbsolutePath != "/" ||
            !string.IsNullOrEmpty(uri.Query) ||
            !string.IsNullOrEmpty(uri.Fragment) ||
            value.Contains(',', StringComparison.Ordinal))
        {
            return false;
        }

        normalizedOrigin = $"{uri.Scheme.ToLowerInvariant()}://{uri.IdnHost.TrimEnd('.').ToLowerInvariant()}:{uri.Port}";
        return true;
    }
}
