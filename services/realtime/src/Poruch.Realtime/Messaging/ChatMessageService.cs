using System.Text;
using Poruch.Realtime.Data;
using Poruch.Realtime.Membership;
using Poruch.Realtime.RateLimiting;

namespace Poruch.Realtime.Messaging;

public sealed class ChatMessageService(
    ICoreMembershipClient membership,
    IMessageRateLimiter rateLimiter,
    ChatMessageStore messageStore)
{
    public Task<bool> IsMemberAsync(
        Guid eventId,
        string userId,
        string bearerToken,
        CancellationToken cancellationToken)
    {
        return membership.IsMemberAsync(eventId, userId, bearerToken, cancellationToken);
    }

    public async Task<(ChatMessage Message, bool Created)> SendAsync(
        Guid eventId,
        string userId,
        string bearerToken,
        Guid clientMessageId,
        string content,
        CancellationToken cancellationToken)
    {
        if (eventId == Guid.Empty || clientMessageId == Guid.Empty ||
            string.IsNullOrWhiteSpace(userId) || userId.Length > 200)
        {
            throw new ChatMessageValidationException("Event, user, and client message IDs are required.");
        }

        if (string.IsNullOrWhiteSpace(content) || Encoding.UTF8.GetByteCount(content) > 4096)
        {
            throw new ChatMessageValidationException("Message must contain 1 to 4096 UTF-8 bytes.");
        }

        if (!await membership.IsMemberAsync(eventId, userId, bearerToken, cancellationToken))
        {
            throw new ChatMembershipDeniedException();
        }

        var existing = await messageStore.FindAsync(eventId, userId, clientMessageId, cancellationToken);
        if (existing is not null)
        {
            return (existing, false);
        }

        if (!await rateLimiter.TryAcquireAsync(userId, cancellationToken))
        {
            throw new ChatMessageRateLimitException();
        }

        var message = new ChatMessage
        {
            Id = Guid.NewGuid(),
            EventId = eventId,
            SenderId = userId,
            ClientMessageId = clientMessageId,
            Content = content,
            CreatedAt = DateTimeOffset.UtcNow
        };

        return await messageStore.SaveOrGetAsync(message, cancellationToken);
    }
}

public sealed class ChatMessageValidationException(string message) : Exception(message);

public sealed class ChatMembershipDeniedException : Exception;

public sealed class ChatMessageRateLimitException : Exception;
