using System.ComponentModel.DataAnnotations;

namespace NetCoreAngularApp.Template.Application.Common.Models;

public class BasePaginationQuery
{
    [Range(1, int.MaxValue)]
    public required int Page { get; init; } = 1;

    [Range(1, 100)]
    public required int PageSize { get; init; } = 10;
}
