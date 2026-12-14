using System.Text;

namespace Poruch.CoreApi.Services;

public static class EventDemandConcept
{
    public static string Normalize(string value)
    {
        var normalized = value.Normalize(NormalizationForm.FormKC);
        var result = new StringBuilder(normalized.Length);
        var previousWasWhitespace = true;

        foreach (var character in normalized)
        {
            if (char.IsWhiteSpace(character))
            {
                if (!previousWasWhitespace)
                {
                    result.Append(' ');
                    previousWasWhitespace = true;
                }

                continue;
            }

            result.Append(character);
            previousWasWhitespace = false;
        }

        return result.ToString().Trim().ToUpperInvariant().Normalize(NormalizationForm.FormKC);
    }
}
