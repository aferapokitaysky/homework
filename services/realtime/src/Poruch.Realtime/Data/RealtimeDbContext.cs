using Microsoft.EntityFrameworkCore;

namespace Poruch.Realtime.Data;

public sealed class RealtimeDbContext(DbContextOptions<RealtimeDbContext> options) : DbContext(options)
{
    public DbSet<ChatMessage> Messages => Set<ChatMessage>();
    public DbSet<ProcessedDomainEvent> ProcessedDomainEvents => Set<ProcessedDomainEvent>();

    public DbSet<PushSubscriptionRecord> PushSubscriptions => Set<PushSubscriptionRecord>();
    public DbSet<PushDelivery> PushDeliveries => Set<PushDelivery>();
    public DbSet<UserNotification> Notifications => Set<UserNotification>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema("realtime");
        var message = modelBuilder.Entity<ChatMessage>();
        message.ToTable("chat_messages");
        message.HasKey(item => item.Id);
        message.Property(item => item.Id).HasColumnName("id");
        message.Property(item => item.EventId).HasColumnName("event_id");
        message.Property(item => item.SenderId).HasColumnName("sender_id").HasMaxLength(200).IsRequired();
        message.Property(item => item.ClientMessageId).HasColumnName("client_message_id");
        message.Property(item => item.Content).HasColumnName("content").HasMaxLength(4096).IsRequired();
        message.Property(item => item.CreatedAt).HasColumnName("created_at").HasColumnType("timestamp with time zone");
        message.HasIndex(item => new { item.EventId, item.SenderId, item.ClientMessageId })
            .IsUnique()
            .HasDatabaseName("ux_chat_messages_event_sender_client");
        message.HasIndex(item => new { item.EventId, item.CreatedAt, item.Id })
            .HasDatabaseName("ix_chat_messages_event_created_id");

        var subscription = modelBuilder.Entity<PushSubscriptionRecord>();
        subscription.ToTable("push_subscriptions");
        subscription.HasKey(item => item.Id);
        subscription.Property(item => item.Endpoint).HasMaxLength(2048).IsRequired();
        subscription.Property(item => item.P256dh).HasMaxLength(100).IsRequired();
        subscription.Property(item => item.Auth).HasMaxLength(100).IsRequired();
        subscription.HasIndex(item => item.Endpoint).IsUnique();
        subscription.HasIndex(item => item.UserId);

        var delivery = modelBuilder.Entity<PushDelivery>();
        delivery.ToTable("push_deliveries");
        delivery.HasKey(item => new { item.NotificationId, item.SubscriptionId });
        delivery.HasIndex(item => item.NextAttempt);
        delivery.HasOne<UserNotification>().WithMany().HasForeignKey(item => item.NotificationId).OnDelete(DeleteBehavior.Cascade);
        delivery.HasOne<PushSubscriptionRecord>().WithMany().HasForeignKey(item => item.SubscriptionId).OnDelete(DeleteBehavior.Cascade);

        var notification = modelBuilder.Entity<UserNotification>();
        notification.ToTable("user_notifications");
        notification.HasKey(item => item.Id);
        notification.Property(item => item.Id).HasColumnName("id");
        notification.Property(item => item.UserId).HasColumnName("user_id");
        notification.Property(item => item.Kind).HasColumnName("kind").HasMaxLength(40).IsRequired();
        notification.Property(item => item.TargetId).HasColumnName("target_id");
        notification.Property(item => item.EventId).HasColumnName("event_id");
        notification.Property(item => item.Title).HasColumnName("title").HasMaxLength(200);
        notification.Property(item => item.CreatedAt).HasColumnName("created_at");
        notification.Property(item => item.ReadAt).HasColumnName("read_at");
        notification.HasIndex(item => new { item.UserId, item.CreatedAt, item.Id });

        var processedEvent = modelBuilder.Entity<ProcessedDomainEvent>();
        processedEvent.ToTable("processed_domain_events");
        processedEvent.HasKey(item => item.Id);
        processedEvent.Property(item => item.Id).HasColumnName("id");
        processedEvent.Property(item => item.ProcessedAt)
            .HasColumnName("processed_at")
            .HasColumnType("timestamp with time zone");
    }
}
