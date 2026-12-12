using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using FluentAssertions;
using NetCoreAngularApp.Template.Application.Common.Models;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.Common.Models;

public class BasePaginationQueryTests
{
    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    [InlineData(100, true)]
    [InlineData(101, false)]
    public void Validate_ShouldMatchExpected_WhenPageSizeGiven(int pageSize, bool expected)
    {
        // Arrange
        var sut = new BasePaginationQuery { Page = 1, PageSize = pageSize };

        // Act
        var actual = IsValid(sut);

        // Assert
        actual.Should().Be(expected);
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    [InlineData(1_000_000, true)]
    [InlineData(1_000_001, false)]
    public void Validate_ShouldMatchExpected_WhenPageGiven(int page, bool expected)
    {
        // Arrange
        var sut = new BasePaginationQuery { Page = page, PageSize = 10 };

        // Act
        var actual = IsValid(sut);

        // Assert
        actual.Should().Be(expected);
    }

    private static bool IsValid(BasePaginationQuery query) =>
        Validator.TryValidateObject(
            query,
            new ValidationContext(query),
            new List<ValidationResult>(),
            validateAllProperties: true);
}
