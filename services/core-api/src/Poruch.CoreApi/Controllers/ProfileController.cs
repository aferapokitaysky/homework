using System.ComponentModel.DataAnnotations;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Infrastructure;
using Poruch.CoreApi.Services;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/me/profile")]
[Authorize]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ProfileController(
    UserManager<ApplicationUser> users,
    IAvatarObjectStore avatars,
    AvatarImageProcessor imageProcessor,
    ILogger<ProfileController> logger) : ControllerBase
{
    private static readonly Regex PhonePattern = new(@"^\+[1-9][0-9]{7,14}$", RegexOptions.Compiled);
    private static readonly Regex TelegramPattern = new(@"^[A-Za-z][A-Za-z0-9_]{4,31}$", RegexOptions.Compiled);

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var user = await users.GetUserAsync(User);
        return user is null ? Unauthorized() : Ok(ToResponse(user));
    }

    [HttpPatch]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Update(UpdateProfileRequest request)
    {
        var user = await users.GetUserAsync(User);
        if (user is null) return Unauthorized();

        if (request.DisplayName is null && request.Interests is null &&
            request.ShowInterestsOnProfile is null && request.Contacts is null &&
            request.ShowContactsToFriendsAndParticipants is null &&
            request.ShowEventHistoryOnProfile is null && request.Bio is null)
            return BadRequest(new ProblemDetails { Status = 400, Title = "At least one profile field is required" });

        string? displayName = null;
        if (request.DisplayName is not null)
        {
            displayName = request.DisplayName.Trim();
            if (displayName.Length is < 2 or > 80)
                return BadRequest(new ProblemDetails { Status = 400, Title = "Display name must contain between 2 and 80 characters" });
        }

        List<string>? interests = null;
        if (request.Interests is not null)
        {
            if (request.Interests.Count > 20 || request.Interests.Any(item => item is null || item.Trim().Length > 40))
                return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid profile fields" });

            interests = request.Interests
                .Select(item => item.Trim())
                .Where(item => item.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        (string? ContactEmail, string? Phone, string? Telegram)? contacts = null;
        if (request.Contacts is not null)
        {
            if (!TryNormalizeContacts(request.Contacts, out var normalizedContacts))
                return BadRequest(new ProblemDetails
                {
                    Status = 400,
                    Title = "Contact details are invalid",
                    Detail = "Use a valid contact email, an E.164 phone number, and a Telegram username."
                });

            contacts = normalizedContacts;
        }

        string? bio = null;
        if (request.Bio is not null)
        {
            bio = request.Bio.Trim();
            if (bio.EnumerateRunes().Count() > 280 ||
                bio.EnumerateRunes().Any(rune => Rune.IsControl(rune) && rune.Value is not ('\n' or '\r' or '\t')))
                return BadRequest(new ProblemDetails { Status = 400, Title = "Bio must be plain text up to 280 characters" });
        }

        if (displayName is not null) user.DisplayName = displayName;
        if (interests is not null) user.Interests = interests;
        if (request.ShowInterestsOnProfile is { } showInterests)
            user.ShowInterestsOnProfile = showInterests;
        if (contacts is { } value && request.Contacts is { } contactRequest)
        {
            if (contactRequest.ContactEmail.ValueKind != JsonValueKind.Undefined) user.ContactEmail = value.ContactEmail;
            if (contactRequest.Phone.ValueKind != JsonValueKind.Undefined) user.ContactPhone = value.Phone;
            if (contactRequest.Telegram.ValueKind != JsonValueKind.Undefined) user.ContactTelegram = value.Telegram;
        }
        if (request.ShowContactsToFriendsAndParticipants is { } showContacts)
            user.ShowContactsToFriendsAndParticipants = showContacts;
        if (request.ShowEventHistoryOnProfile is { } showEventHistory)
            user.ShowEventHistoryOnProfile = showEventHistory;
        if (bio is not null) user.Bio = string.IsNullOrWhiteSpace(bio) ? null : bio;

        var result = await users.UpdateAsync(user);
        if (!result.Succeeded)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Profile update failed" });

        return Ok(ToResponse(user));
    }

    [HttpPost("avatar")]
    [Consumes("multipart/form-data")]
    [ValidateAntiForgeryToken]
    [RequestSizeLimit(5 * 1024 * 1024 + 64 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = 5 * 1024 * 1024 + 64 * 1024)]
    [EnableRateLimiting("avatar-write")]
    public async Task<IActionResult> UploadAvatar([FromForm] IFormFile? file, CancellationToken cancellationToken)
    {
        var user = await users.GetUserAsync(User);
        if (user is null) return Unauthorized();
        if (file is null || file.Length is < 1 or > AvatarImageProcessor.MaxUploadBytes)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Choose an image up to 5 MB" });

        await using var input = new MemoryStream((int)file.Length);
        await using (var source = file.OpenReadStream())
        {
            var buffer = new byte[81920];
            int read;
            while ((read = await source.ReadAsync(buffer, cancellationToken)) > 0)
            {
                if (input.Length + read > AvatarImageProcessor.MaxUploadBytes)
                    return BadRequest(new ProblemDetails { Status = 400, Title = "Choose an image up to 5 MB" });
                await input.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
            }
        }

        byte[] processed;
        try
        {
            input.Position = 0;
            processed = await imageProcessor.ProcessAsync(input, cancellationToken);
        }
        catch (InvalidAvatarImageException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }

        var newKey = $"avatars/{user.Id:D}/{Guid.NewGuid():N}.webp";
        var oldKey = user.AvatarObjectKey;
        await avatars.PutAsync(newKey, processed, cancellationToken);
        user.AvatarObjectKey = newKey;
        var result = await users.UpdateAsync(user);
        if (!result.Succeeded)
        {
            await DeleteObject(newKey, cancellationToken);
            return Conflict(new ProblemDetails { Status = 409, Title = "Profile changed; retry the upload" });
        }

        if (oldKey is not null) await DeleteObject(oldKey, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { avatarUrl = AvatarUrl(user.Id) });
    }

    [HttpDelete("avatar")]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("avatar-write")]
    public async Task<IActionResult> DeleteAvatar(CancellationToken cancellationToken)
    {
        var user = await users.GetUserAsync(User);
        if (user is null) return Unauthorized();
        if (user.AvatarObjectKey is null) return NoContent();

        var oldKey = user.AvatarObjectKey;
        user.AvatarObjectKey = null;
        var result = await users.UpdateAsync(user);
        if (!result.Succeeded)
            return Conflict(new ProblemDetails { Status = 409, Title = "Profile changed; retry the request" });

        await DeleteObject(oldKey, cancellationToken);
        return NoContent();
    }

    private static ProfileResponse ToResponse(ApplicationUser user) =>
        new(user.Id, user.DisplayName, user.Interests, user.ShowInterestsOnProfile,
            user.ContactEmail, user.ContactPhone, user.ContactTelegram,
            user.ShowContactsToFriendsAndParticipants, user.ShowEventHistoryOnProfile,
            user.Bio, user.AvatarObjectKey is null ? null : AvatarUrl(user.Id));

    private async Task DeleteObject(string key, CancellationToken cancellationToken)
    {
        try
        {
            await avatars.DeleteAsync(key, cancellationToken);
        }
        catch (Exception exception) when (exception is Amazon.S3.AmazonS3Exception or HttpRequestException)
        {
            logger.LogWarning(exception, "Could not remove an obsolete avatar object");
        }
    }

    private static string AvatarUrl(Guid userId) => $"/api/v1/users/{userId:D}/avatar";

    private static bool TryNormalizeContacts(ProfileContactsUpdate contacts,
        out (string? ContactEmail, string? Phone, string? Telegram) normalized)
    {
        if (!TryReadContact(contacts.ContactEmail, out var email) ||
            !TryReadContact(contacts.Phone, out var phone) ||
            !TryReadContact(contacts.Telegram, out var telegram))
        {
            normalized = default;
            return false;
        }

        if (telegram?.StartsWith('@') == true)
            telegram = telegram[1..];

        var validEmail = email is null || email.Length <= 254 && new EmailAddressAttribute().IsValid(email);
        var validPhone = phone is null || phone.Length <= 16 && PhonePattern.IsMatch(phone);
        var validTelegram = telegram is null || telegram.Length <= 32 && TelegramPattern.IsMatch(telegram);
        if (!validEmail || !validPhone || !validTelegram)
        {
            normalized = default;
            return false;
        }

        normalized = (email, phone, telegram is null ? null : $"@{telegram}");
        return true;
    }

    private static bool TryReadContact(JsonElement value, out string? normalized)
    {
        normalized = null;
        if (value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)
            return true;
        if (value.ValueKind != JsonValueKind.String)
            return false;

        normalized = NormalizeOptional(value.GetString());
        return true;
    }

    private static string? NormalizeOptional(string? value)
    {
        var normalized = value?.Trim();
        return string.IsNullOrEmpty(normalized) ? null : normalized;
    }
}
