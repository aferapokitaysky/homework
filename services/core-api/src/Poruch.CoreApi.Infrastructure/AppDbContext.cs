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
    public DbSet<ModerationDecisionAudit> ModerationDecisionAudits => Set<ModerationDecisionAudit>();
    public DbSet<SavedEvent> SavedEvents => Set<SavedEvent>();
    public DbSet<UserFollow> UserFollows => Set<UserFollow>();
    public DbSet<Friendship> Friendships => Set<Friendship>();
    public DbSet<EventInvitation> EventInvitations => Set<EventInvitation>();
    public DbSet<EventReview> EventReviews => Set<EventReview>();
    public DbSet<EventReviewEligibility> EventReviewEligibilities => Set<EventReviewEligibility>();
    public DbSet<RecommendationFeedback> RecommendationFeedbacks => Set<RecommendationFeedback>();
    public DbSet<OutboxEvent> OutboxEvents => Set<OutboxEvent>();
    public DbSet<EventDemand> EventDemands => Set<EventDemand>();
    public DbSet<EventDemandVote> EventDemandVotes => Set<EventDemandVote>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<ApplicationUser>(entity =>
        {
            entity.Property(user => user.DisplayName).HasMaxLength(80).IsRequired();
            entity.Property(user => user.Bio).HasMaxLength(280);
            entity.Property(user => user.AvatarObjectKey).HasMaxLength(128);
            entity.Property(user => user.Interests).HasColumnType("text[]").IsRequired();
            entity.Property(user => user.ShowInterestsOnProfile).HasDefaultValue(false).IsRequired();
            entity.Property(user => user.ShowEventHistoryOnProfile).HasDefaultValue(false).IsRequired();
            entity.Property(user => user.ContactEmail).HasMaxLength(254);
            entity.Property(user => user.ContactPhone).HasMaxLength(16);
            entity.Property(user => user.ContactTelegram).HasMaxLength(33);
            entity.Property(user => user.ShowContactsToFriendsAndParticipants).HasDefaultValue(false).IsRequired();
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
            entity.Property(item => item.CoverObjectKey).HasMaxLength(128);
            entity.Property(item => item.GalleryPhotoIds).HasColumnType("uuid[]").IsRequired();
            entity.Property(item => item.CompletionRecordedAt);
            entity.HasIndex(item => new { item.Status, item.StartsAt });
            entity.HasIndex(item => new { item.Visibility, item.StartsAt });
            entity.HasIndex(item => new { item.Status, item.EndsAt, item.CompletionRecordedAt });
        });

        builder.Entity<ParticipationRequest>(entity =>
        {
            entity.ToTable("participation_requests");
            entity.HasKey(item => item.Id);
            entity.HasIndex(item => new { item.EventId, item.UserId }).IsUnique();
            entity.HasIndex(item => new { item.EventId, item.Status });
            entity.HasIndex(item => new { item.UserId, item.Status, item.EventId });
        });

        builder.Entity<Report>(entity =>
        {
            entity.ToTable("reports");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Reason).HasMaxLength(1000).IsRequired();
            entity.Property(item => item.Resolution).HasMaxLength(1000);
            entity.HasIndex(item => new { item.Status, item.CreatedAt });
        });

        builder.Entity<ModerationDecisionAudit>(entity =>
        {
            entity.ToTable("moderation_decision_audits", table =>
            {
                table.HasCheckConstraint("CK_moderation_audits_old_status_open", "\"OldStatus\" = 0");
                table.HasCheckConstraint("CK_moderation_audits_new_status_terminal", "\"NewStatus\" IN (1, 2)");
            });
            entity.HasKey(item => item.Id);
            entity.HasIndex(item => new { item.ReportId, item.CreatedAt, item.Id });
            entity.HasOne<Report>().WithMany().HasForeignKey(item => item.ReportId)
                .OnDelete(DeleteBehavior.Restrict);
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

        builder.Entity<UserFollow>(entity =>
        {
            entity.ToTable("user_follows", table => table.HasCheckConstraint(
                "CK_user_follows_no_self_follow", "\"FollowerId\" <> \"FollowedId\""));
            entity.HasKey(item => new { item.FollowerId, item.FollowedId });
            entity.HasIndex(item => new { item.FollowedId, item.CreatedAt });
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.FollowerId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.FollowedId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<Friendship>(entity =>
        {
            entity.ToTable("friendships", table =>
            {
                table.HasCheckConstraint("CK_friendships_ordered_pair", "\"UserIdA\" < \"UserIdB\"");
                table.HasCheckConstraint("CK_friendships_requester_in_pair",
                    "\"RequestedByUserId\" = \"UserIdA\" OR \"RequestedByUserId\" = \"UserIdB\"");
            });
            entity.HasKey(item => new { item.UserIdA, item.UserIdB });
            entity.HasIndex(item => new { item.UserIdA, item.Status, item.UpdatedAt });
            entity.HasIndex(item => new { item.UserIdB, item.Status, item.UpdatedAt });
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.UserIdA)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.UserIdB)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.RequestedByUserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<EventInvitation>(entity =>
        {
            entity.ToTable("event_invitations");
            entity.HasKey(item => item.Id);
            entity.HasIndex(item => new { item.EventId, item.InviteeId }).IsUnique();
            entity.HasIndex(item => new { item.InviteeId, item.Status, item.CreatedAt });
            entity.HasOne<EventRecord>().WithMany().HasForeignKey(item => item.EventId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.InviterId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.InviteeId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<EventReview>(entity =>
        {
            entity.ToTable("event_reviews", table =>
            {
                table.HasCheckConstraint("CK_event_reviews_event_rating", "\"EventRating\" BETWEEN 1 AND 5");
                table.HasCheckConstraint("CK_event_reviews_organizer_rating", "\"OrganizerRating\" BETWEEN 1 AND 5");
                table.HasCheckConstraint("CK_event_reviews_comment_length", "\"Comment\" IS NULL OR char_length(\"Comment\") <= 2000");
            });
            entity.HasKey(item => item.Id);
            entity.HasIndex(item => new { item.EventId, item.UserId }).IsUnique();
            entity.HasIndex(item => new { item.EventId, item.Visibility, item.ModerationStatus, item.CreatedAt });
            entity.HasIndex(item => new { item.ModeratorId, item.ModeratedAt });
            entity.HasOne<EventRecord>().WithMany().HasForeignKey(item => item.EventId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.UserId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.ModeratorId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        builder.Entity<EventReviewEligibility>(entity =>
        {
            entity.ToTable("event_review_eligibilities");
            entity.HasKey(item => new { item.EventId, item.UserId });
            entity.HasIndex(item => new { item.UserId, item.RecordedAt });
            entity.HasOne<EventRecord>().WithMany().HasForeignKey(item => item.EventId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<RecommendationFeedback>(entity =>
        {
            entity.ToTable("recommendation_feedbacks", table => table.HasCheckConstraint(
                "CK_recommendation_feedbacks_feedback", "\"Feedback\" IN (1, 2)"));
            entity.HasKey(item => new { item.UserId, item.EventId });
            entity.HasIndex(item => new { item.UserId, item.Feedback });
            entity.HasOne<EventRecord>().WithMany().HasForeignKey(item => item.EventId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<OutboxEvent>(entity =>
        {
            entity.ToTable("outbox_events");
            entity.HasKey(item => item.Id);
            entity.Property(item => item.EventType).HasMaxLength(100).IsRequired();
            entity.Property(item => item.RecipientUserId);
            entity.Property(item => item.Payload).HasColumnType("jsonb");
            entity.Property(item => item.LastError).HasMaxLength(200);
            entity.HasIndex(item => new { item.PublishedAt, item.NextAttemptAt, item.LockedUntil });
            entity.HasIndex(item => new { item.AggregateId, item.EventType })
                .IsUnique()
                .HasFilter("\"EventType\" = 'event.completed'");
            entity.HasIndex(item => new { item.AggregateId, item.RecipientUserId })
                .IsUnique()
                .HasFilter("\"EventType\" = 'review.requested'");
        });

        builder.Entity<EventDemand>(entity =>
        {
            entity.ToTable("event_demands", table =>
            {
                table.HasCheckConstraint("CK_event_demands_title_key_not_empty", "char_length(\"TitleKey\") >= 3");
                table.HasCheckConstraint("CK_event_demands_category_key_not_empty", "char_length(\"CategoryKey\") >= 2");
                table.HasCheckConstraint("CK_event_demands_city_key_not_empty", "char_length(\"CityKey\") >= 2");
            });
            entity.HasKey(item => item.Id);
            entity.Property(item => item.Title).HasMaxLength(120).IsRequired();
            entity.Property(item => item.TitleKey).HasMaxLength(120).IsRequired();
            entity.Property(item => item.Category).HasMaxLength(60).IsRequired();
            entity.Property(item => item.CategoryKey).HasMaxLength(60).IsRequired();
            entity.Property(item => item.City).HasMaxLength(100).IsRequired();
            entity.Property(item => item.CityKey).HasMaxLength(100).IsRequired();
            entity.HasIndex(item => new { item.CityKey, item.CategoryKey, item.TitleKey }).IsUnique();
            entity.HasIndex(item => new { item.CityKey, item.CategoryKey, item.CreatedAt });
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.CreatedByUserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<EventDemandVote>(entity =>
        {
            entity.ToTable("event_demand_votes");
            entity.HasKey(item => new { item.EventDemandId, item.UserId });
            entity.HasIndex(item => new { item.UserId, item.CreatedAt });
            entity.HasOne<EventDemand>().WithMany().HasForeignKey(item => item.EventDemandId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<ApplicationUser>().WithMany().HasForeignKey(item => item.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
