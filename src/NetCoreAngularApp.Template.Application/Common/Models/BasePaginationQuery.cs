namespace NetCoreAngularApp.Template.Application.Common.Models;

public class BasePaginationQuery
{
    public const int MaxPageSize = 100;

    public required int Page { get; init; } = 1;

    public required int PageSize { get; init; } = 10;

    public string? Validate()
    {
        if (Page < 1)
        {
            return "page must be >= 1";
        }

        if (PageSize is < 1 or > MaxPageSize)
        {
            return $"pageSize must be between 1 and {MaxPageSize}";
        }

        return null;
    }
}
