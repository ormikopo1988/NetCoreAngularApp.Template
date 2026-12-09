using FluentAssertions;
using NetCoreAngularApp.Template.Application.Common.Models;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.Common.Models;

public class PaginatedListTests
{
    // Init-only properties: each case builds its own list in Arrange.
    private PaginatedList<int> _sut = null!;

    [Theory]
    [InlineData(1, 10, 25, true)]
    [InlineData(2, 10, 25, true)]
    [InlineData(3, 10, 25, false)]
    [InlineData(2, 10, 20, false)]
    [InlineData(1, 10, 0, false)]
    public void HasNextPage_ShouldReflectItemsBeyondThisPage_WhenTotalIsKnown(
        int page, int pageSize, int total, bool expected)
    {
        // Arrange
        _sut = new PaginatedList<int>
        {
            Items = [],
            Page = page,
            PageSize = pageSize,
            Total = total
        };

        // Act
        var hasNextPage = _sut.HasNextPage;

        // Assert
        hasNextPage.Should().Be(expected);
    }
}
