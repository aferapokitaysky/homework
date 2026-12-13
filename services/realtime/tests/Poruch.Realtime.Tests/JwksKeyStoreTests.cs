using System.Security.Cryptography;
using Microsoft.IdentityModel.Tokens;
using Poruch.Realtime.Authentication;

namespace Poruch.Realtime.Tests;

public sealed class JwksKeyStoreTests
{
    [Fact]
    public void ParsesRsaSigningKeyFromJwks()
    {
        using var rsa = RSA.Create(2048);
        var parameters = rsa.ExportParameters(false);
        var json = $$"""
            {
              "keys": [
                {
                  "kty": "RSA",
                  "use": "sig",
                  "alg": "RS256",
                  "kid": "core-signing-key",
                  "n": "{{Base64UrlEncoder.Encode(parameters.Modulus!)}}",
                  "e": "{{Base64UrlEncoder.Encode(parameters.Exponent!)}}"
                }
              ]
            }
            """;

        var keys = JwksKeyStore.ParseRsaSigningKeys(json);

        var key = Assert.IsType<RsaSecurityKey>(Assert.Single(keys));
        Assert.Equal("core-signing-key", key.KeyId);
        Assert.Equal(2048, key.KeySize);
    }

    [Fact]
    public void RejectsNonRsaSigningKeyFromJwks()
    {
        const string json = """
            {
              "keys": [
                {
                  "kty": "oct",
                  "use": "sig",
                  "alg": "HS256",
                  "kid": "symmetric-key",
                  "k": "c2VjcmV0"
                }
              ]
            }
            """;

        var keys = JwksKeyStore.ParseRsaSigningKeys(json);

        Assert.Empty(keys);
    }
}
