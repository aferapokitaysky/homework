using Microsoft.AspNetCore.Identity;

namespace Poruch.CoreApi.Infrastructure;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public string DisplayName { get; set; } = string.Empty;
    public List<string> Interests { get; set; } = [];
    public bool ShowInterestsOnProfile { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
