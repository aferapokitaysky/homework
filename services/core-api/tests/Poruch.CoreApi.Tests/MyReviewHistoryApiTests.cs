using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Poruch.CoreApi.Domain;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Tests;

public sealed class MyReviewHistoryApiTests : IClassFixture<PostgresFixture>, IDisposable
{
    private readonly WebApplicationFactory<Program> factory;
    private readonly HttpClient anonymous;

    public MyReviewHistoryApiTests(PostgresFixture fixture)
    {
        Environment.SetEnvironmentVariable("ConnectionStrings__Postgres", fixture.ConnectionString);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:Postgres"] = fixture.ConnectionString,
                    ["Cors:AllowedOrigins:0"] = "http://localhost",
                    ["Internal:ServiceToken"] = "test-service-token"
                })));
        anonymous = CreateClient();
    }

    [Fact]
    public async Task AnonymousRequestIsRejected()
    {
        using var response = await anonymous.GetAsync("/api/v1/me/reviews");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task HistoryReturnsOnlyCurrentUsersPrivateAndModeratedReviews()
    {
        using var author = CreateClient();
        using var other = CreateClient();
        var authorId = await Register(author, "my-review-author");
        var otherId = await Register(other, "my-review-other");
        var privateEventId = await CreateEvent(author, "Private session", "Private");
        var publicEventId = await CreateEvent(author, "Public meetup");
        var now = DateTimeOffset.UtcNow;
        var privateReviewId = Guid.NewGuid();
        var publicReviewId = Guid.NewGuid();
        var otherReviewId = Guid.NewGuid();

        await SeedReview(new EventReview
        {
            Id = privateReviewId,
            EventId = privateEventId,
            UserId = authorId,
            EventRating = 2,
            OrganizerRating = 4,
            Comment = "Private comment",
            Visibility = EventReviewVisibility.Private,
            ModerationStatus = EventReviewModerationStatus.Pending,
            CreatedAt = now.AddMinutes(-2),
            UpdatedAt = now.AddMinutes(-1)
        });
        await SeedReview(new EventReview
        {
            Id = publicReviewId,
            EventId = publicEventId,
            UserId = authorId,
            EventRating = 5,
            OrganizerRating = 3,
            Comment = "Approved comment",
            Visibility = EventReviewVisibility.Public,
            ModerationStatus = EventReviewModerationStatus.Approved,
            CreatedAt = now,
            UpdatedAt = now.AddSeconds(1)
        });
        await SeedReview(new EventReview
        {
            Id = otherReviewId,
            EventId = publicEventId,
            UserId = otherId,
            EventRating = 1,
            OrganizerRating = 1,
            Comment = "Other user's review",
            CreatedAt = now.AddMinutes(1),
            UpdatedAt = now.AddMinutes(1)
        });

        using var response = await author.GetAsync($"/api/v1/me/reviews?userId={otherId}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = document.RootElement;
        Assert.Equal(2, root.GetProperty("total").GetInt32());
        var items = root.GetProperty("items").EnumerateArray().ToArray();
        Assert.Equal(2, items.Length);
        Assert.Equal(publicReviewId, items[0].GetProperty("id").GetGuid());
        Assert.Equal(privateReviewId, items[1].GetProperty("id").GetGuid());

        Assert.Equal(publicEventId, items[0].GetProperty("eventId").GetGuid());
        Assert.Equal("Public meetup", items[0].GetProperty("title").GetString());
        Assert.Equal("gathering", items[0].GetProperty("category").GetString());
        Assert.True(items[0].GetProperty("startsAt").GetDateTimeOffset() > now.AddDays(1));
        Assert.Equal(5, items[0].GetProperty("eventRating").GetInt32());
        Assert.Equal(3, items[0].GetProperty("organizerRating").GetInt32());
        Assert.Equal("Approved comment", items[0].GetProperty("comment").GetString());
        Assert.Equal("Public", items[0].GetProperty("visibility").GetString());
        Assert.Equal("Approved", items[0].GetProperty("moderationStatus").GetString());
        AssertDatabaseTimestamp(now, items[0].GetProperty("createdAt").GetDateTimeOffset());
        AssertDatabaseTimestamp(now.AddSeconds(1), items[0].GetProperty("updatedAt").GetDateTimeOffset());

        Assert.Equal("Private", items[1].GetProperty("visibility").GetString());
        Assert.Equal("Pending", items[1].GetProperty("moderationStatus").GetString());

        using var otherResponse = await other.GetAsync($"/api/v1/me/reviews?userId={authorId}");
        using var otherDocument = JsonDocument.Parse(await otherResponse.Content.ReadAsStringAsync());
        Assert.Equal(1, otherDocument.RootElement.GetProperty("total").GetInt32());
        Assert.Equal(otherReviewId, otherDocument.RootElement.GetProperty("items")[0].GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task PaginationUsesCreatedAtThenIdAndRejectsInvalidLimits()
    {
        using var author = CreateClient();
        var userId = await Register(author, "my-review-pages");
        var timestamp = DateTimeOffset.UtcNow;
        var ids = new[] { Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid() }.Order().ToArray();

        foreach (var (id, index) in ids.Select((id, index) => (id, index)))
        {
            var eventId = await CreateEvent(author, $"Paged reviews {index}");
            await SeedReview(new EventReview
            {
                Id = id,
                EventId = eventId,
                UserId = userId,
                EventRating = index + 1,
                OrganizerRating = 5 - index,
                CreatedAt = timestamp,
                UpdatedAt = timestamp.AddMinutes(index)
            });
        }

        using var first = await author.GetAsync("/api/v1/me/reviews?page=1&pageSize=2");
        using var firstJson = JsonDocument.Parse(await first.Content.ReadAsStringAsync());
        Assert.Equal(ids.OrderDescending().Take(2), firstJson.RootElement.GetProperty("items")
            .EnumerateArray().Select(item => item.GetProperty("id").GetGuid()));
        Assert.Equal(3, firstJson.RootElement.GetProperty("total").GetInt32());
        Assert.Equal(1, firstJson.RootElement.GetProperty("page").GetInt32());
        Assert.Equal(2, firstJson.RootElement.GetProperty("pageSize").GetInt32());

        using var second = await author.GetAsync("/api/v1/me/reviews?page=2&pageSize=2");
        using var secondJson = JsonDocument.Parse(await second.Content.ReadAsStringAsync());
        Assert.Equal(ids.Min(), Assert.Single(secondJson.RootElement.GetProperty("items").EnumerateArray())
            .GetProperty("id").GetGuid());

        foreach (var path in new[]
        {
            "/api/v1/me/reviews?page=0",
            "/api/v1/me/reviews?page=1&pageSize=0",
            "/api/v1/me/reviews?page=1&pageSize=51",
            "/api/v1/me/reviews?page=2147483647&pageSize=50"
        })
        {
            using var invalid = await author.GetAsync(path);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        }

        foreach (var pageSize in new[] { 1, 50 })
        {
            using var boundary = await author.GetAsync($"/api/v1/me/reviews?page=1&pageSize={pageSize}");
            Assert.Equal(HttpStatusCode.OK, boundary.StatusCode);
        }
    }

    private HttpClient CreateClient() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<Guid> Register(HttpClient client, string prefix)
    {
        var csrf = await Csrf(client);
        using var response = await Send(client, HttpMethod.Post, "/api/v1/auth/register", csrf, new
        {
            email = $"{prefix}-{Guid.NewGuid():N}@example.test",
            password = "MvpPassword2026",
            displayName = "Review author"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("user").GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CreateEvent(HttpClient organizer, string title, string visibility = "Public")
    {
        var startsAt = DateTimeOffset.UtcNow.AddDays(2);
        using var response = await Send(organizer, HttpMethod.Post, "/api/v1/events", await Csrf(organizer), new
        {
            title,
            description = "Review history integration test",
            category = "gathering",
            startsAt,
            endsAt = startsAt.AddHours(2),
            visibility,
            capacity = 20,
            latitude = 50.45,
            longitude = 30.52,
            venue = "Test venue"
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private async Task SeedReview(EventReview review)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.EventReviews.Add(review);
        await db.SaveChangesAsync();
    }

    private static void AssertDatabaseTimestamp(DateTimeOffset expected, DateTimeOffset actual) =>
        Assert.InRange(Math.Abs((actual - expected).Ticks), 0, 10);

    private static async Task<string> Csrf(HttpClient client)
    {
        using var response = await client.GetAsync("/api/v1/auth/csrf");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("token").GetString()!;
    }

    private static async Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string path,
        string? csrf = null, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (csrf is not null) request.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(request);
    }

    public void Dispose()
    {
        anonymous.Dispose();
        factory.Dispose();
    }
}
