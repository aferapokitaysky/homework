using System.Net;
using Poruch.Realtime.Push;

namespace Poruch.Realtime.Tests;

public sealed class PushRetryPolicyTests
{
    [Theory]
    [InlineData(HttpStatusCode.BadRequest, true)]
    [InlineData(HttpStatusCode.RequestEntityTooLarge, true)]
    [InlineData(HttpStatusCode.TooManyRequests, false)]
    [InlineData(HttpStatusCode.InternalServerError, false)]
    [InlineData(HttpStatusCode.Unauthorized, false)]
    public void ClassifiesRejectedPayloads(HttpStatusCode status, bool permanent)
    {
        Assert.Equal(permanent, PushRetryPolicy.IsPermanentDeliveryFailure(status));
    }

    [Theory]
    [InlineData(1, 30)]
    [InlineData(2, 60)]
    [InlineData(7, 1920)]
    public void FailedDeliveryUsesExponentialDelay(int attempts, int seconds)
    {
        var now = DateTimeOffset.UnixEpoch;
        Assert.Equal(now.AddSeconds(seconds), PushRetryPolicy.NextAttempt(now, attempts));
    }

    [Theory]
    [InlineData(8)]
    [InlineData(100)]
    public void ExhaustedDeliveryIsNotRetried(int attempts)
    {
        Assert.Null(PushRetryPolicy.NextAttempt(DateTimeOffset.UnixEpoch, attempts));
    }

    [Fact]
    public void AttemptCountMustBePositive()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => PushRetryPolicy.NextAttempt(DateTimeOffset.UnixEpoch, 0));
    }
}
