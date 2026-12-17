using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Poruch.Realtime.Push;

public static class PushPolicy
{
    public static bool ValidSubject(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || !Uri.TryCreate(value, UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme == Uri.UriSchemeHttps) return !string.IsNullOrEmpty(uri.Host) && uri.UserInfo.Length == 0;
        return uri.Scheme == "mailto" && value.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)
            && string.IsNullOrEmpty(uri.Query) && string.IsNullOrEmpty(uri.Fragment)
            && System.Net.Mail.MailAddress.TryCreate(value[7..], out _);
    }

    public static bool ValidEndpoint(string? value)
    {
        if (value is null || value.Length > 2048 || !Uri.TryCreate(value, UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || uri.UserInfo.Length != 0
            || uri.Fragment.Length != 0) return false;

        var host = uri.IdnHost.ToLowerInvariant();
        return host == "fcm.googleapis.com" || host == "updates.push.services.mozilla.com"
            || host.EndsWith(".push.apple.com", StringComparison.Ordinal)
            || host.EndsWith(".notify.windows.com", StringComparison.Ordinal);
    }

    public static bool ValidKey(string? value, int bytes)
    {
        if (value is null || !Regex.IsMatch(value, "^[A-Za-z0-9_-]+$")) return false;
        try
        {
            var padded = value.Replace('-', '+').Replace('_', '/');
            padded = padded.PadRight((padded.Length + 3) / 4 * 4, '=');
            return Convert.FromBase64String(padded).Length == bytes;
        }
        catch (FormatException) { return false; }
    }
}

public sealed class PushOptions
{
    public string? Subject { get; set; }
    public string? PublicKey { get; set; }
    public string? PrivateKey { get; set; }
    public bool Enabled => PushPolicy.ValidSubject(Subject) && PushPolicy.ValidKey(PublicKey, 65)
        && PushPolicy.ValidKey(PrivateKey, 32);
}
