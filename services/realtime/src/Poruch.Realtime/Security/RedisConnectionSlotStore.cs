using StackExchange.Redis;

namespace Poruch.Realtime.Security;

public sealed class RedisConnectionSlotStore(IConnectionMultiplexer connection) : IConnectionSlotStore
{
    private const int ConnectionLimit = 5;

    private const string AcquireScript = """
        local key = KEYS[1]
        local time = redis.call('TIME')
        local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
        local expiresAt = tonumber(ARGV[2])
        redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
        if expiresAt <= now then
            if redis.call('ZCARD', key) == 0 then redis.call('DEL', key) end
            return -1
        end
        if redis.call('ZCARD', key) >= tonumber(ARGV[3]) then
            return 0
        end
        redis.call('ZADD', key, expiresAt, ARGV[1])
        local latest = redis.call('ZREVRANGE', key, 0, 0, 'WITHSCORES')
        if #latest > 0 then
            redis.call('PEXPIRE', key, math.max(1, tonumber(latest[2]) - now))
        end
        return 1
        """;

    private const string ReleaseScript = """
        local key = KEYS[1]
        local time = redis.call('TIME')
        local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
        redis.call('ZREM', key, ARGV[1])
        redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
        local remaining = redis.call('ZCARD', key)
        if remaining == 0 then
            redis.call('DEL', key)
            return 0
        end
        local latest = redis.call('ZREVRANGE', key, 0, 0, 'WITHSCORES')
        redis.call('PEXPIRE', key, math.max(1, tonumber(latest[2]) - now))
        return remaining
        """;

    public async Task<bool> TryAcquireAsync(string accountKey, string connectionId, DateTimeOffset expiresAt)
    {
        var result = await connection.GetDatabase().ScriptEvaluateAsync(
            AcquireScript,
            [new RedisKey(accountKey)],
            [connectionId, expiresAt.ToUnixTimeMilliseconds(), ConnectionLimit]);

        return (long)result == 1;
    }

    public async Task ReleaseAsync(string accountKey, string connectionId)
    {
        await connection.GetDatabase().ScriptEvaluateAsync(
            ReleaseScript,
            [new RedisKey(accountKey)],
            [connectionId]);
    }
}
