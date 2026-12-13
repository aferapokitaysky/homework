using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using Microsoft.IdentityModel.Tokens;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Security;

public interface IJwtTokenService
{
    Task<(string Token, DateTimeOffset ExpiresAt)> CreateAsync(ApplicationUser user);
    object GetJsonWebKeySet();
}

public sealed class JwtKeyMaterial : IDisposable
{
    private readonly RSA rsa;
    public RsaSecurityKey SigningKey { get; }
    public string Issuer { get; }
    public string Audience { get; }

    public JwtKeyMaterial(IConfiguration configuration, IHostEnvironment environment)
    {
        Issuer = configuration["Jwt:Issuer"] ?? "poruch-core-api";
        Audience = configuration["Jwt:Audience"] ?? "poruch-realtime";
        var pem = configuration["Jwt:SigningPrivateKeyPem"]?.Replace("\\n", "\n", StringComparison.Ordinal);

        rsa = RSA.Create(3072);
        if (!string.IsNullOrWhiteSpace(pem))
        {
            rsa.ImportFromPem(pem);
        }
        else if (environment.IsProduction())
        {
            throw new InvalidOperationException("Jwt:SigningPrivateKeyPem must be configured in production.");
        }

        SigningKey = new RsaSecurityKey(rsa) { KeyId = Convert.ToHexString(SHA256.HashData(rsa.ExportSubjectPublicKeyInfo()))[..24] };
    }

    public object GetJsonWebKeySet()
    {
        var parameters = rsa.ExportParameters(false);
        return new
        {
            keys = new[]
            {
                new
                {
                    kty = "RSA",
                    use = "sig",
                    alg = "RS256",
                    kid = SigningKey.KeyId,
                    n = Base64UrlEncoder.Encode(parameters.Modulus!),
                    e = Base64UrlEncoder.Encode(parameters.Exponent!)
                }
            }
        };
    }

    public void Dispose() => rsa.Dispose();
}

public sealed class JwtTokenService(JwtKeyMaterial keyMaterial, UserManager<ApplicationUser> users) : IJwtTokenService
{
    private static readonly TimeSpan TokenLifetime = TimeSpan.FromMinutes(10);
    private readonly UserManager<ApplicationUser> users = users;

    public async Task<(string Token, DateTimeOffset ExpiresAt)> CreateAsync(ApplicationUser user)
    {
        var now = DateTimeOffset.UtcNow;
        var expiresAt = now.Add(TokenLifetime);
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new(JwtRegisteredClaimNames.Email, user.Email ?? string.Empty),
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.UserName ?? user.Id.ToString())
        };
        claims.AddRange((await users.GetRolesAsync(user)).Select(role => new Claim(ClaimTypes.Role, role)));

        var token = new JwtSecurityToken(
            keyMaterial.Issuer,
            keyMaterial.Audience,
            claims,
            now.UtcDateTime,
            expiresAt.UtcDateTime,
            new SigningCredentials(keyMaterial.SigningKey, SecurityAlgorithms.RsaSha256));
        return (new JwtSecurityTokenHandler().WriteToken(token), expiresAt);
    }

    public object GetJsonWebKeySet() => keyMaterial.GetJsonWebKeySet();
}
