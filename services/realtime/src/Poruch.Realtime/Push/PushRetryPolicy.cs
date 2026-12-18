using System.Net;

namespace Poruch.Realtime.Push;

public static class PushRetryPolicy
{
    public static bool IsPermanentDeliveryFailure(HttpStatusCode status) =>
        status is HttpStatusCode.BadRequest or HttpStatusCode.RequestEntityTooLarge;

    public static DateTimeOffset? NextAttempt(DateTimeOffset now, int failedAttempts)
    {
        if (failedAttempts < 1) throw new ArgumentOutOfRangeException(nameof(failedAttempts));
        if (failedAttempts >= 8) return null;

        return now.AddSeconds(Math.Min(3600, 15 * Math.Pow(2, failedAttempts)));
    }
}
