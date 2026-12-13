using Poruch.Realtime.Authentication;

namespace Poruch.Realtime.Tests;

public sealed class RealtimeAuthSelectorTests
{
    [Fact]
    public void QueryTokenIsAcceptedOnlyForTheEventsHub()
    {
        Assert.Equal(
            RealtimeAuthSelector.BearerScheme,
            RealtimeAuthSelector.Select("/hubs/events", null, "jwt", false, false));
        Assert.Equal(
            RealtimeAuthSelector.BearerScheme,
            RealtimeAuthSelector.Select("/api/v1/events", null, "jwt", false, false));
    }

    [Fact]
    public void AuthorizationHeaderTakesPrecedenceOverAnIdentityCookie()
    {
        Assert.Equal(
            RealtimeAuthSelector.BearerScheme,
            RealtimeAuthSelector.Select("/hubs/events", "Bearer token", null, true, true));
    }

    [Fact]
    public void IdentityCookieIsUsedOnlyWhenExplicitlyEnabled()
    {
        Assert.Equal(
            RealtimeAuthSelector.CookieScheme,
            RealtimeAuthSelector.Select("/hubs/events", null, null, true, true));
        Assert.Equal(
            RealtimeAuthSelector.BearerScheme,
            RealtimeAuthSelector.Select("/hubs/events", null, null, true, false));
    }
}
