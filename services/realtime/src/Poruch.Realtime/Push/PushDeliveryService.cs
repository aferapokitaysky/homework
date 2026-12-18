using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Poruch.Realtime.Data;
using WebPush;

namespace Poruch.Realtime.Push;

public sealed class PushDeliveryService(
    IServiceScopeFactory scopes, IOptions<PushOptions> options, TimeProvider clock,
    ILogger<PushDeliveryService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled) return;
        using var client = new WebPushClient(new HttpClientHandler { AllowAutoRedirect = false });
        var vapid = new VapidDetails(options.Value.Subject, options.Value.PublicKey, options.Value.PrivateKey);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<RealtimeDbContext>();
                await using var transaction = await db.Database.BeginTransactionAsync(stoppingToken);
                var now = clock.GetUtcNow();
                // Блокировка строки исключает одновременную отправку несколькими экземплярами.
                var due = await db.PushDeliveries.FromSqlInterpolated(
                    $"""SELECT * FROM realtime.push_deliveries WHERE "NextAttempt" <= {now} ORDER BY "NextAttempt" LIMIT 1 FOR UPDATE SKIP LOCKED""")
                    .ToListAsync(stoppingToken);
                var delivery = due.SingleOrDefault();
                if (delivery is not null)
                {
                    var subscription = await db.PushSubscriptions.SingleAsync(x => x.Id == delivery.SubscriptionId, stoppingToken);
                    var notification = await db.Notifications.SingleAsync(x => x.Id == delivery.NotificationId, stoppingToken);
                    if (notification.UserId != subscription.UserId || !PushPolicy.ValidEndpoint(subscription.Endpoint))
                    {
                        db.PushDeliveries.Remove(delivery);
                    }
                    else
                    {
                        var payload = JsonSerializer.Serialize(new
                        {
                            id = notification.Id,
                            eventId = notification.EventId ?? (notification.Kind == "review" ? notification.TargetId : (Guid?)null),
                            title = "Поруч",
                            body = notification.Kind == "approved" ? "Заявка одобрена"
                                : notification.Kind == "rejected" ? "Заявка отклонена" : "Событие завершилось. Оставьте отзыв."
                        });
                        try
                        {
                            await client.SendNotificationAsync(new PushSubscription(subscription.Endpoint, subscription.P256dh, subscription.Auth),
                                payload, vapid, stoppingToken);
                            db.PushDeliveries.Remove(delivery);
                        }
                        catch (WebPushException exception) when (exception.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
                        {
                            db.PushSubscriptions.Remove(subscription);
                        }
                        catch (WebPushException exception) when (PushRetryPolicy.IsPermanentDeliveryFailure(exception.StatusCode))
                        {
                            db.PushDeliveries.Remove(delivery);
                            logger.LogWarning("Push payload rejected for notification {NotificationId}, status {Status}.",
                                delivery.NotificationId, exception.StatusCode);
                        }
                        catch (Exception exception) when (exception is not OperationCanceledException)
                        {
                            delivery.Attempts++;
                            var nextAttempt = PushRetryPolicy.NextAttempt(now, delivery.Attempts);
                            if (nextAttempt is null) db.PushDeliveries.Remove(delivery);
                            else delivery.NextAttempt = nextAttempt.Value;
                            logger.LogWarning("Push delivery failed for notification {NotificationId}, attempt {Attempt}.",
                                delivery.NotificationId, delivery.Attempts);
                        }
                    }
                    await db.SaveChangesAsync(stoppingToken);
                }
                await transaction.CommitAsync(stoppingToken);
                if (delivery is not null) continue;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception)
            {
                logger.LogError(exception, "Push delivery worker failed.");
            }
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }
    }
}
