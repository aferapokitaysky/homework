namespace Poruch.Realtime.Data;

public sealed class PushSubscriptionRecord
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public required string Endpoint { get; set; }
    public required string P256dh { get; set; }
    public required string Auth { get; set; }
}

public sealed class PushDelivery
{
    public Guid NotificationId { get; set; }
    public Guid SubscriptionId { get; set; }
    public int Attempts { get; set; }
    public DateTimeOffset NextAttempt { get; set; }
}
