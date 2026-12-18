using Poruch.Realtime.Push;

namespace Poruch.Realtime.Tests;

public sealed class PushPolicyTests
{
    [Fact]
    public void PushRequiresCompleteConfiguration()
    {
        var options = new PushOptions
        {
            Subject = "mailto:admin@example.com",
            PublicKey = Convert.ToBase64String(new byte[65]).TrimEnd('='),
            PrivateKey = Convert.ToBase64String(new byte[32]).TrimEnd('=')
        };
        Assert.True(options.Enabled);
        options.PrivateKey = null;
        Assert.False(options.Enabled);
    }

    [Theory]
    [InlineData("mailto:admin@example.com", true)]
    [InlineData("https://example.com/contact", true)]
    [InlineData("not-a-subject", false)]
    [InlineData("mailto:invalid", false)]
    [InlineData("http://example.com", false)]
    [InlineData(null, false)]
    public void SubjectMustBeContactUri(string? subject, bool expected)
    {
        Assert.Equal(expected, PushPolicy.ValidSubject(subject));
    }

    [Theory]
    [InlineData("https://fcm.googleapis.com/fcm/send/test", true)]
    [InlineData("https://updates.push.services.mozilla.com/wpush/v2/test", true)]
    [InlineData("https://web.push.apple.com/test", true)]
    [InlineData("http://127.0.0.1/test", false)]
    [InlineData("https://fcm.googleapis.com.evil.test/test", false)]
    [InlineData("https://fcm.googleapis.com@localhost/test", false)]
    [InlineData("https://fcm.googleapis.com:8443/test", false)]
    public void EndpointMustBelongToSupportedPushProvider(string endpoint, bool expected)
    {
        Assert.Equal(expected, PushPolicy.ValidEndpoint(endpoint));
    }

    [Fact]
    public void KeysMustHaveExpectedDecodedLength()
    {
        var key = Convert.ToBase64String(new byte[16]).TrimEnd('=');
        Assert.True(PushPolicy.ValidKey(key, 16));
        Assert.False(PushPolicy.ValidKey(key, 65));
        Assert.False(PushPolicy.ValidKey("../", 16));
    }
}
