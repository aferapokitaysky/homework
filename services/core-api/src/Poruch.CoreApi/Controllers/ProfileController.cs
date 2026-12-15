using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Poruch.CoreApi.Contracts;
using Poruch.CoreApi.Infrastructure;

namespace Poruch.CoreApi.Controllers;

[ApiController]
[Route("api/v1/me/profile")]
[Authorize]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ProfileController(UserManager<ApplicationUser> users) : ControllerBase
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

        if (request.DisplayName is null && request.Interests is null && request.ShowInterestsOnProfile is null &&
            request.Contacts is null && request.ShowContactsToFriendsAndParticipants is null)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid profile fields" });

        string? displayName = null;
        if (request.DisplayName is not null)
        {
            if (string.IsNullOrWhiteSpace(request.DisplayName))
                return BadRequest(new ProblemDetails { Status = 400, Title = "Display name must contain between 2 and 80 characters" });
            displayName = request.DisplayName.Trim();
            if (displayName.Length is < 2 or > 80)
                return BadRequest(new ProblemDetails { Status = 400, Title = "Display name must contain between 2 and 80 characters" });
        }

        if (request.Interests is { } requestedInterests &&
            (requestedInterests.Count > 20 || requestedInterests.Any(item => item is null || item.Trim().Length > 40)))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid profile fields" });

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

        var interests = request.Interests?.Select(item => item.Trim())
            .Where(item => item.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(20)
            .ToList();

        if (displayName is not null) user.DisplayName = displayName;
        if (interests is not null) user.Interests = interests;
        if (request.ShowInterestsOnProfile is { } showInterests)
            user.ShowInterestsOnProfile = showInterests;
        if (contacts is { } value)
        {
            user.ContactEmail = value.ContactEmail;
            user.ContactPhone = value.Phone;
            user.ContactTelegram = value.Telegram;
        }
        if (request.ShowContactsToFriendsAndParticipants is { } showContacts)
            user.ShowContactsToFriendsAndParticipants = showContacts;
        var result = await users.UpdateAsync(user);
        if (!result.Succeeded)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Profile update failed" });

        return Ok(ToResponse(user));
    }

    private static ProfileResponse ToResponse(ApplicationUser user) =>
        new(user.Id, user.DisplayName, user.Interests, user.ShowInterestsOnProfile,
            user.ContactEmail, user.ContactPhone, user.ContactTelegram,
            user.ShowContactsToFriendsAndParticipants);

    private static bool TryNormalizeContacts(ProfileContactsUpdate contacts,
        out (string? ContactEmail, string? Phone, string? Telegram) normalized)
    {
        var email = NormalizeOptional(contacts.ContactEmail);
        var phone = NormalizeOptional(contacts.Phone);
        var telegram = NormalizeOptional(contacts.Telegram);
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

    private static string? NormalizeOptional(string? value)
    {
        var normalized = value?.Trim();
        return string.IsNullOrEmpty(normalized) ? null : normalized;
    }
}
