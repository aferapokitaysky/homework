using Microsoft.EntityFrameworkCore;

namespace Poruch.Realtime.Data;

public sealed class RealtimeDbContext(DbContextOptions<RealtimeDbContext> options) : DbContext(options)
{
    public DbSet<ChatMessage> Messages => Set<ChatMessage>();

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
    }
}
