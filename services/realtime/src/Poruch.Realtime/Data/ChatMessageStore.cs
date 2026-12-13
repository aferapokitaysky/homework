using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Poruch.Realtime.Data;

public sealed class ChatMessageStore(RealtimeDbContext database)
{
    public Task<ChatMessage?> FindAsync(
        Guid eventId,
        string senderId,
        Guid clientMessageId,
        CancellationToken cancellationToken)
    {
        return database.Messages.AsNoTracking().FirstOrDefaultAsync(
            message => message.EventId == eventId &&
                       message.SenderId == senderId &&
                       message.ClientMessageId == clientMessageId,
            cancellationToken);
    }

    public async Task<(ChatMessage Message, bool Created)> SaveOrGetAsync(
        ChatMessage message,
        CancellationToken cancellationToken)
    {
        var existing = await FindAsync(
            message.EventId,
            message.SenderId,
            message.ClientMessageId,
            cancellationToken);
        if (existing is not null)
        {
            return (existing, false);
        }

        database.Messages.Add(message);

        try
        {
            await database.SaveChangesAsync(cancellationToken);
            return (message, true);
        }
        catch (DbUpdateException exception) when (IsDeduplicationConflict(exception))
        {
            database.Entry(message).State = EntityState.Detached;
            existing = await FindAsync(
                message.EventId,
                message.SenderId,
                message.ClientMessageId,
                cancellationToken);

            if (existing is null)
            {
                throw;
            }

            return (existing, false);
        }
    }

    private static bool IsDeduplicationConflict(DbUpdateException exception)
    {
        return exception.GetBaseException() is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: "ux_chat_messages_event_sender_client"
        };
    }
}
