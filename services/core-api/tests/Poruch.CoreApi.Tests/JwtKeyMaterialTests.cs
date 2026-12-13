using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Poruch.CoreApi.Security;

namespace Poruch.CoreApi.Tests;

public sealed class JwtKeyMaterialTests
{
    [Fact]
    public void ProductionRequiresSigningSecret()
    {
        var configuration = new ConfigurationBuilder().Build();

        var exception = Assert.Throws<InvalidOperationException>(() =>
            new JwtKeyMaterial(configuration, new TestHostEnvironment("Production")));

        Assert.Contains("JWT_SIGNING_PRIVATE_KEY_PEM", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("JWT_SIGNING_PRIVATE_KEY_PEM", false)]
    [InlineData("Jwt:SigningPrivateKeyPem", true)]
    public void ProductionLoadsSigningKeyFromEnvironmentSecretConfiguration(string key, bool escape)
    {
        using var rsa = RSA.Create(3072);
        var pem = rsa.ExportPkcs8PrivateKeyPem();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [key] = escape ? pem.Replace("\n", "\\n") : pem
            })
            .Build();

        using var material = new JwtKeyMaterial(configuration, new TestHostEnvironment("Production"));

        Assert.Equal(rsa.ExportSubjectPublicKeyInfo(), material.SigningKey.Rsa.ExportSubjectPublicKeyInfo());
    }

    [Theory]
    [InlineData(3072, true)]
    [InlineData(2048, false)]
    public void ProductionRejectsPublicOrWeakKeys(int bits, bool publicOnly)
    {
        using var rsa = RSA.Create(bits);
        var config = new ConfigurationManager
        {
            ["JWT_SIGNING_PRIVATE_KEY_PEM"] = publicOnly ? rsa.ExportSubjectPublicKeyInfoPem() : rsa.ExportPkcs8PrivateKeyPem()
        };

        Assert.Throws<InvalidOperationException>(() => new JwtKeyMaterial(config, new TestHostEnvironment("Production")));
    }

    private sealed class TestHostEnvironment(string environmentName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = environmentName;
        public string ApplicationName { get; set; } = "Poruch.CoreApi.Tests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
