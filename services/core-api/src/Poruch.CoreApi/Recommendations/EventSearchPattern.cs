namespace Poruch.CoreApi.Recommendations;

public static class EventSearchPattern
{
    public static string Contains(string text) => "%" + text.Trim()
        .Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
}
