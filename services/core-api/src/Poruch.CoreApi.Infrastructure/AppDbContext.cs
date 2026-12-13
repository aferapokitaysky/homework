using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Domain;

namespace Poruch.CoreApi.Infrastructure;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<EventRecord> Events => Set<EventRecord>();
    public DbSet<ParticipationRequest> ParticipationRequests => Set<ParticipationRequest>();
    public DbSet<Report> Reports => Set<Report>();
    public DbSet<SavedEvent> SavedEvents => Set<SavedEvent>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<ApplicationUser>(entity =>
        {
            entity.Property(user => user.DisplayName).HasMaxLength(80).IsRequired();
            entity.Property(user => user.Interests).HasColumnType("text[]").IsRequired();
            entity.HasIndex(user => user.NormalizedEmail).IsUnique();
        });

        builder.Entity<EventRecord>(entity =>
        {
            entity.ToTable("events");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Title).HasMaxLength(120).IsRequired();
            entity.Property(item => item.Description).HasMaxLength(5000).IsRequired();
            entity.Property(item => item.Category).HasMaxLength(60).IsRequired();
            entity.Property(item => item.Venue).HasMaxLength(120);
            entity.HasIndex(item => new { item.Status, item.StartsAt });
            entity.HasIndex(item => new { item.Visibility, item.StartsAt });
        });

        builder.Entity<ParticipationRequest>(entity =>
        {
            entity.ToTable("participation_requests");
            entity.HasKey(item => item.Id);
            entity.HasIndex(item => new { item.EventId, item.UserId }).IsUnique();
            entity.HasIndex(item => new { item.EventId, item.Status });
        });

        builder.Entity<Report>(entity =>
        {
            entity.ToTable("reports");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Reason).HasMaxLength(1000).IsRequired();
            entity.Property(item => item.Resolution).HasMaxLength(1000);
            entity.HasIndex(item => new { item.Status, item.CreatedAt });
        });

        builder.Entity<SavedEvent>(entity =>
        {
            entity.ToTable("saved_events");
            entity.HasKey(item => new { item.UserId, item.EventId });
            entity.HasIndex(item => new { item.UserId, item.SavedAt });
            entity.HasOne<ApplicationUser>()
                .WithMany()
                .HasForeignKey(item => item.UserId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<EventRecord>()
                .WithMany()
                .HasForeignKey(item => item.EventId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
