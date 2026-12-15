using System.ComponentModel.DataAnnotations;

namespace Poruch.CoreApi.Services;

public sealed class EventDemandOptions
{
    public const string SectionName = "EventDemand";

    [Range(1, 100000)]
    public int NotificationThreshold { get; set; } = 25;
}
