using Microsoft.AspNetCore.Identity;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Security;

public sealed class BootstrapAdminInitializer(UserManager<ApplicationUser> users, AppDbContext db)
{
    public async Task InitializeAsync(string? email, string? password)
    {
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password)) return;

        var existingUser = await users.FindByEmailAsync(email);
        if (existingUser is not null) return;

        var admin = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            DisplayName = "Administrator"
        };

        await using var transaction = await db.Database.BeginTransactionAsync();
        var createResult = await users.CreateAsync(admin, password);
        if (!createResult.Succeeded)
            throw new InvalidOperationException("Unable to create bootstrap administrator.");

        var roleResult = await users.AddToRoleAsync(admin, "admin");
        if (!roleResult.Succeeded)
            throw new InvalidOperationException("Unable to assign administrator role.");

        await transaction.CommitAsync();
    }
}
