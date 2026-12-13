namespace Poruch.Realtime.Messaging;

public sealed record ChatMessageView(
    Guid Id,
    Guid EventId,
    string SenderId,
    Guid ClientMessageId,
    string Content,
    DateTimeOffset CreatedAt);
