using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Poruch.Realtime.Authentication;
using Poruch.Realtime.Data;
using Poruch.Realtime.Messaging;

namespace Poruch.Realtime.Hubs;

[Authorize]
public sealed class EventsHub(
    ChatMessageService messageService,
    ILogger<EventsHub> logger) : Hub
{
    public async Task JoinEvent(Guid eventId)
    {
        if (eventId == Guid.Empty)
        {
            throw new HubException("Invalid event ID.");
        }

        var (userId, bearerToken) = await GetIdentityAsync();
        try
        {
            if (!await messageService.IsMemberAsync(eventId, userId, bearerToken, Context.ConnectionAborted))
            {
                await Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId));
                throw new HubException("You do not have access to this event chat.");
            }
        }
        catch (Exception exception) when (exception is not HubException and not OperationCanceledException)
        {
            logger.LogError(exception, "Core membership check failed for event {EventId}.", eventId);
            throw new HubException("Unable to verify event membership.");
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, RoomName(eventId));
    }

    public Task LeaveEvent(Guid eventId)
    {
        return Groups.RemoveFromGroupAsync(Context.ConnectionId, RoomName(eventId));
    }

    public async Task<ChatMessageView> SendMessage(Guid eventId, string content, Guid clientMessageId)
    {
        var (userId, bearerToken) = await GetIdentityAsync();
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
