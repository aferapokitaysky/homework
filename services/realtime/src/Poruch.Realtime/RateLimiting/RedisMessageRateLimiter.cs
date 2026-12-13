using System.Security.Cryptography;
using System.Text;
using StackExchange.Redis;

namespace Poruch.Realtime.RateLimiting;

public sealed class RedisMessageRateLimiter(IConnectionMultiplexer connection) : IMessageRateLimiter
{
    private const int Limit = 30;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);
    private const string Script = """
        local key = KEYS[1]
        local time = redis.call('TIME')
        local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
        local cutoff = now - tonumber(ARGV[1])
        redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
        if redis.call('ZCARD', key) >= tonumber(ARGV[2]) then
            return 0
        end
        redis.call('ZADD', key, now, ARGV[3])
        redis.call('PEXPIRE', key, ARGV[1])
        return 1
        """;

    public async Task<bool> TryAcquireAsync(string userId, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var userKey = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(userId))).ToLowerInvariant();
        var result = await connection.GetDatabase().ScriptEvaluateAsync(
            Script,
            [new RedisKey($"poruch:chat-rate:{userKey}")],
            [
                (long)Window.TotalMilliseconds,
                Limit,
                Guid.NewGuid().ToString("N")
            ]);

        return (long)result == 1;
    }
}
