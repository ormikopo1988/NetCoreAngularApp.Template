using AwesomeAssertions;
using NetCoreAngularApp.Template.Application.Common.Models;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.Common.Models;

public class BasePaginationQueryTests
{
    [Theory]
    [InlineData(1, 1)]
    [InlineData(1, BasePaginationQuery.MaxPageSize)]
    [InlineData(5, 10)]
    public void Validate_ShouldReturnNull_WhenPageAndPageSizeAreWithinLimits(
        int page,
        int pageSize)
    {
        // Arrange
        var query = new BasePaginationQuery { Page = page, PageSize = pageSize };

        // Act
        var error = query.Validate();

        // Assert
        error.Should().BeNull();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void Validate_ShouldReturnError_WhenPageIsLessThanOne(int page)
    {
        // Arrange
        var query = new BasePaginationQuery { Page = page, PageSize = 10 };

        // Act
        var error = query.Validate();

        // Assert
        error.Should().Be("page must be >= 1");
    }

    [Theory]
    [InlineData(0)]
    [InlineData(BasePaginationQuery.MaxPageSize + 1)]
    public void Validate_ShouldReturnError_WhenPageSizeIsOutOfRange(int pageSize)
    {
        // Arrange
        var query = new BasePaginationQuery { Page = 1, PageSize = pageSize };

        // Act
        var error = query.Validate();

        // Assert
        error.Should().Be($"pageSize must be between 1 and {BasePaginationQuery.MaxPageSize}");
    }
}
