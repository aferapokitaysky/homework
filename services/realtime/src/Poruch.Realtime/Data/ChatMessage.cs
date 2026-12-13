namespace Poruch.Realtime.Data;

public sealed class ChatMessage
{
    public Guid Id { get; set; }
    public Guid EventId { get; set; }
    public required string SenderId { get; set; }
    public Guid ClientMessageId { get; set; }
    public required string Content { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
