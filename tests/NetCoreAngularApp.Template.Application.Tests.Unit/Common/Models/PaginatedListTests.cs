using FluentAssertions;
using NetCoreAngularApp.Template.Application.Common.Models;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.Common.Models;

public class PaginatedListTests
{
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
        var list = new PaginatedList<int>
        {
            Items = [],
            Page = page,
            PageSize = pageSize,
            Total = total
        };

        // Act
        var hasNextPage = list.HasNextPage;

        // Assert
        hasNextPage.Should().Be(expected);
    }
}
