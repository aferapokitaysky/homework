using Poruch.Realtime.Security;

namespace Poruch.Realtime.Tests;

public sealed class HubOriginPolicyTests
{
    private static readonly string[] AllowedOrigins = ["https://poruch.example", "http://localhost:3000"];

    [Theory]
    [InlineData("https://poruch.example")]
    [InlineData("HTTPS://PORUCH.EXAMPLE:443")]
    [InlineData("http://localhost:3000")]
    public void AllowsExactNormalizedOrigin(string origin)
    {
        Assert.True(HubOriginPolicy.IsAllowed(origin, AllowedOrigins));
    }

    [Theory]
    [InlineData("https://poruch.example.attacker.test")]
    [InlineData("https://attacker.test/poruch.example")]
    [InlineData("https://poruch.example:444")]
    [InlineData("https://user@poruch.example")]
    public void RejectsOriginOutsideExactAllowlist(string origin)
    {
        Assert.False(HubOriginPolicy.IsAllowed(origin, AllowedOrigins));
    }

    [Theory]
    [InlineData("")]
    [InlineData("null")]
    [InlineData("https://poruch.example/path")]
    [InlineData("https://poruch.example?token=secret")]
    [InlineData("https://poruch.example, https://attacker.test")]
    [InlineData("https://poruch.example/")]
    [InlineData("https://poruch.example:invalid")]
    [InlineData("https://poruch.example ")]
    [InlineData("http://*")]
    public void RejectsInvalidOrigin(string origin)
    {
        Assert.False(HubOriginPolicy.IsAllowed(origin, AllowedOrigins));
    }

    [Fact]
    public void AllowsMissingOriginForNativeBearerClients()
    {
        Assert.True(HubOriginPolicy.IsAllowed(null, AllowedOrigins));
    }
}
