using System.Collections.Generic;
using AwesomeAssertions;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Models;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.WeatherForecasts.Models;

public class WeatherForecastsQueryTests
{
    public static IEnumerable<object?[]> LocationsWithinLimit =>
    [
        [null],
        [""],
        [new string('a', 100)],
        [" " + new string('a', 100) + " "]
    ];

    [Theory]
    [MemberData(nameof(LocationsWithinLimit))]
    public void ValidateLocation_ShouldReturnNull_WhenLengthWithinLimit(string? location)
    {
        // Arrange
        var query = new WeatherForecastsQuery { Page = 1, PageSize = 10, Location = location };

        // Act
        var error = query.ValidateLocation();

        // Assert
        error.Should().BeNull();
    }

    [Fact]
    public void ValidateLocation_ShouldReturnError_WhenNormalizedLengthExceedsLimit()
    {
        // Arrange
        var query = new WeatherForecastsQuery { Page = 1, PageSize = 10, Location = new string('a', 101) };

        // Act
        var error = query.ValidateLocation();

        // Assert
        error.Should().Be("location must be at most 100 characters");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ​ ")]
    public void LocationKey_ShouldUseDefault_WhenLocationBlank(string? location)
    {
        // Arrange
        var query = new WeatherForecastsQuery { Page = 1, PageSize = 10, Location = location };

        // Act
        var key = query.LocationKey("Athens");

        // Assert
        key.Should().Be("ATHENS");
    }

    [Theory]
    [InlineData("athens", "ATHENS")]
    [InlineData(" Athens ", "ATHENS")]
    [InlineData("athens\t", "ATHENS")]
    [InlineData("athens​", "ATHENS")]
    [InlineData("Athéns", "ATHÉNS")]
    public void LocationKey_ShouldNormalize_WhenInputVaries(string location, string expected)
    {
        // Arrange
        var query = new WeatherForecastsQuery { Page = 1, PageSize = 10, Location = location };

        // Act
        var key = query.LocationKey("Paris");

        // Assert
        key.Should().Be(expected);
    }
}
