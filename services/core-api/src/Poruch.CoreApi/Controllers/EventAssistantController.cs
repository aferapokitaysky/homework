using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/assistant")]
[Authorize]
[EnableRateLimiting("recommendations")]
public sealed class EventAssistantController(
    AppDbContext db, IHttpClientFactory clients, IConfiguration configuration) : ControllerBase
{
    public sealed record Turn(string? Question, string? Answer);
    public sealed record Question(string? Text, Turn[]? History);
    public sealed record AssistantAnswer(string Answer);

    [HttpPost]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Ask(Question question, CancellationToken cancellationToken)
    {
        var text = question.Text?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > 1000) return BadRequest();
        var history = question.History ?? [];
        if (history.Length > 5 || history.Any(turn => turn is null ||
            string.IsNullOrWhiteSpace(turn.Question) || turn.Question.Length > 1000 ||
            string.IsNullOrWhiteSpace(turn.Answer) || turn.Answer.Length > 4000)) return BadRequest();
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        var serviceUrl = configuration["AI_SERVICE_URL"];
        var token = configuration["AI_SERVICE_TOKEN"];
        if (!Uri.TryCreate(serviceUrl, UriKind.Absolute, out var uri) ||
            uri.Scheme is not ("http" or "https") || string.IsNullOrWhiteSpace(token))
            return StatusCode(503);

        // Внешнему сервису передаём только публичные события.
        var events = await db.Events.AsNoTracking()
            .Where(e => e.Visibility == EventVisibility.Public && e.Status == EventStatus.Published &&
                e.EndsAt > DateTimeOffset.UtcNow)
            .OrderBy(e => e.StartsAt).Take(30)
            .Select(e => new { e.Title, e.Category, e.StartsAt, Venue = e.Venue ?? "" })
            .ToArrayAsync(cancellationToken);

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(uri, "/internal/v1/assistant"))
            {
                Content = JsonContent.Create(new { Question = text, History = history, Events = events.Select(e => new {
                    e.Title, e.Category, StartsAt = e.StartsAt.ToString("O"), e.Venue
                }) })
            };
            request.Headers.Add("X-Service-Token", token);
            using var client = clients.CreateClient("event-assistant");
            using var response = await client.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode) return StatusCode(503);
            var answer = await response.Content.ReadFromJsonAsync<AssistantAnswer>(cancellationToken);
            return string.IsNullOrWhiteSpace(answer?.Answer) || answer.Answer.Length > 4000
                ? StatusCode(503) : Ok(answer);
        }
        catch (Exception error) when (error is HttpRequestException or JsonException ||
            error is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            return StatusCode(503);
        }
    }
}
