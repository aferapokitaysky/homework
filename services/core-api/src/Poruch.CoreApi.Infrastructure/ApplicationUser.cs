using Microsoft.AspNetCore.Identity;

namespace Poruch.CoreApi.Infrastructure;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public string DisplayName { get; set; } = string.Empty;
    public string? Bio { get; set; }
    public string? AvatarObjectKey { get; set; }
    public List<string> Interests { get; set; } = [];
    public bool ShowInterestsOnProfile { get; set; }
    public bool ShowEventHistoryOnProfile { get; set; }
    public string? ContactEmail { get; set; }
    public string? ContactPhone { get; set; }
    public string? ContactTelegram { get; set; }
    public bool ShowContactsToFriendsAndParticipants { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
