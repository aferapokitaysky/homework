using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Poruch.Realtime.Authentication;
using Poruch.Realtime.Data;
using Poruch.Realtime.Messaging;
using Poruch.Realtime.Security;

namespace Poruch.Realtime.Hubs;

[Authorize]
public sealed class EventsHub(
    ChatMessageService messageService,
    RoomConnectionRegistry roomConnections,
    IConnectionSlotService connectionSlots,
    ILogger<EventsHub> logger) : Hub
{
    public override async Task OnConnectedAsync()
    {
        var principal = Context.User;
        if (principal is null || !await connectionSlots.TryAcquireAsync(principal, Context.ConnectionId))
        {
            throw new HubException("The connection limit was reached or realtime capacity is unavailable.");
        }

        try
        {
            await base.OnConnectedAsync();
        }
        catch
        {
            await connectionSlots.ReleaseAsync(principal, Context.ConnectionId);
            throw;
        }
    }

    public async Task JoinEvent(Guid eventId)
    {
        if (eventId == Guid.Empty)
        {
            throw new HubException("Invalid event ID.");
        }

        var (userId, bearerToken) = await GetIdentityAsync();
        await using var membershipLock = await roomConnections.LockMembershipAsync(
            eventId,
            userId,
            Context.ConnectionAborted);
        if (roomConnections.IsEventCancelled(eventId))
        {
            throw new HubException("This event chat is unavailable.");
        }

        try
        {
            if (!await messageService.IsMemberAsync(eventId, userId, bearerToken, Context.ConnectionAborted))
            {
                await Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId));
                roomConnections.Untrack(eventId, Context.ConnectionId);
                throw new HubException("You do not have access to this event chat.");
            }

            roomConnections.AllowMembership(eventId, userId);
        }
        catch (Exception exception) when (exception is not HubException and not OperationCanceledException)
        {
            logger.LogError(exception, "Core membership check failed for event {EventId}.", eventId);
            throw new HubException("Unable to verify event membership.");
        }

        if (!roomConnections.TryTrack(eventId, userId, Context.ConnectionId))
        {
            throw new HubException("This event chat is unavailable.");
        }

        try
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, RoomName(eventId), Context.ConnectionAborted);
            if (roomConnections.IsEventCancelled(eventId))
            {
                await Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId), Context.ConnectionAborted);
                roomConnections.Untrack(eventId, Context.ConnectionId);
                throw new HubException("This event chat is unavailable.");
            }
        }
        catch
        {
            roomConnections.Untrack(eventId, Context.ConnectionId);
            throw;
        }
    }

    public async Task LeaveEvent(Guid eventId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId), Context.ConnectionAborted);
        roomConnections.Untrack(eventId, Context.ConnectionId);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        try
        {
            if (Context.User is { } principal)
            {
                await connectionSlots.ReleaseAsync(principal, Context.ConnectionId);
            }
        }
        finally
        {
            foreach (var eventId in roomConnections.GetEvents(Context.ConnectionId))
            {
                roomConnections.Untrack(eventId, Context.ConnectionId);
            }

            await base.OnDisconnectedAsync(exception);
        }
    }

    public async Task<ChatMessageView> SendMessage(Guid eventId, string content, Guid clientMessageId)
    {
        var (userId, bearerToken) = await GetIdentityAsync();
        await using var membershipLock = await roomConnections.LockMembershipAsync(
            eventId,
            userId,
            Context.ConnectionAborted);
        if (roomConnections.IsMembershipRevoked(eventId, userId) &&
            !await messageService.IsMemberAsync(eventId, userId, bearerToken, Context.ConnectionAborted))
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId));
            roomConnections.Untrack(eventId, Context.ConnectionId);
            throw new HubException("You do not have access to this event chat.");
        }

        (ChatMessage message, bool created) result;
        try
        {
            result = await messageService.SendAsync(
                eventId,
                userId,
                bearerToken,
                clientMessageId,
                content,
                Context.ConnectionAborted);
        }
        catch (ChatMembershipDeniedException)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId));
            roomConnections.Untrack(eventId, Context.ConnectionId);
            throw new HubException("You do not have access to this event chat.");
        }
        catch (ChatMessageValidationException exception)
        {
            throw new HubException(exception.Message);
        }
        catch (ChatMessageRateLimitException)
        {
            throw new HubException("Message limit reached. Try again in a minute.");
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError(exception, "Unable to process chat message for event {EventId}.", eventId);
            throw new HubException("Chat is temporarily unavailable.");
        }
        roomConnections.AllowMembership(eventId, userId);
        var view = ToView(result.message);
        if (result.created)
        {
            await Clients.Group(RoomName(eventId)).SendAsync(
                "NewMessage",
                view,
                Context.ConnectionAborted);
        }

        return view;
    }

    public static string RoomName(Guid eventId)
    {
        return $"event:{eventId:N}";
    }

    private async Task<(string UserId, string BearerToken)> GetIdentityAsync()
    {
        var userId = Context.User?.FindFirstValue("sub") ?? Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        var httpContext = Context.GetHttpContext() ?? throw new HubException("Connection context is unavailable.");
        var bearerToken = await httpContext.GetTokenAsync(
            RealtimeAuthSelector.Scheme,
            "access_token");

        if (string.IsNullOrWhiteSpace(userId) || string.IsNullOrWhiteSpace(bearerToken))
        {
            throw new HubException("A Core bearer token is required for chat authorization.");
        }

        return (userId, bearerToken);
    }

    private static ChatMessageView ToView(ChatMessage message)
    {
        return new ChatMessageView(
            message.Id,
            message.EventId,
            message.SenderId,
            message.ClientMessageId,
            message.Content,
            message.CreatedAt);
    }
}
