namespace Poruch.CoreApi.Domain;

public sealed class ModerationDecisionAudit
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ReportId { get; init; }
    public Guid ActorId { get; init; }
    public ReportStatus OldStatus { get; init; }
    public ReportStatus NewStatus { get; init; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
}
