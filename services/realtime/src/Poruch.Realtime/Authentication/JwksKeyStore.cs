using System.Net.Http.Json;
using Microsoft.IdentityModel.Tokens;

namespace Poruch.Realtime.Authentication;

public sealed class JwksKeyStore(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration,
    ILogger<JwksKeyStore> logger) : BackgroundService
{
    private SecurityKey[] _keys = [];
    private int _refreshQueued;
    private long _lastUnknownRefreshTicks;

    public bool HasSigningKeys => Volatile.Read(ref _keys).Length > 0;

    public IReadOnlyList<SecurityKey> GetSigningKeys(string? keyId)
    {
        var keys = Volatile.Read(ref _keys);
        var matchingKeys = string.IsNullOrWhiteSpace(keyId)
            ? keys
            : keys.Where(key => string.Equals(key.KeyId, keyId, StringComparison.Ordinal)).ToArray();

        if (matchingKeys.Length == 0)
        {
            QueueUnknownKeyRefresh();
        }

        return matchingKeys;
    }

    public override async Task StartAsync(CancellationToken cancellationToken)
    {
        await base.StartAsync(cancellationToken);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await RefreshAsync(stoppingToken);
                break;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception)
            {
                logger.LogWarning(exception, "Core JWKS is unavailable; token authentication remains closed until keys load.");
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }

        using var timer = new PeriodicTimer(TimeSpan.FromHours(6));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await RefreshAsync(stoppingToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                logger.LogError(exception, "Unable to refresh Core signing keys; previously loaded keys remain active.");
            }
        }
    }

    private void QueueUnknownKeyRefresh()
    {
        var now = DateTime.UtcNow.Ticks;
        var last = Interlocked.Read(ref _lastUnknownRefreshTicks);
        if (now - last < TimeSpan.FromMinutes(1).Ticks ||
            Interlocked.CompareExchange(ref _lastUnknownRefreshTicks, now, last) != last)
        {
            return;
        }

        if (Interlocked.CompareExchange(ref _refreshQueued, 1, 0) != 0)
        {
            return;
        }

        _ = RefreshUnknownKeyAsync();
    }

    private async Task RefreshUnknownKeyAsync()
    {
        try
        {
            await RefreshAsync(CancellationToken.None);
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Unable to refresh Core keys after an unknown JWT key ID.");
        }
        finally
        {
            Volatile.Write(ref _refreshQueued, 0);
        }
    }

    private async Task RefreshAsync(CancellationToken cancellationToken)
    {
        var client = httpClientFactory.CreateClient("core");
        var path = configuration["Auth:JwksPath"] ?? "/api/v1/.well-known/jwks.json";
        using var response = await client.GetAsync(path, cancellationToken);
        response.EnsureSuccessStatusCode();
        var json = await response.Content.ReadAsStringAsync(cancellationToken);
        var parsedKeys = ParseRsaSigningKeys(json);

        if (parsedKeys.Length == 0)
        {
            throw new InvalidOperationException("Core JWKS contains no RSA signing keys.");
        }

        Volatile.Write(ref _keys, parsedKeys);
        logger.LogInformation("Loaded {KeyCount} Core RSA signing keys.", parsedKeys.Length);
    }

    internal static SecurityKey[] ParseRsaSigningKeys(string json) => new JsonWebKeySet(json)
        .GetSigningKeys()
        .OfType<RsaSecurityKey>()
        .ToArray();
}
