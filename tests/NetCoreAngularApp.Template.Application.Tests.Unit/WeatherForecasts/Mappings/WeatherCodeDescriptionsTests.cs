using AwesomeAssertions;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Mappings;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.WeatherForecasts.Mappings;

public class WeatherCodeDescriptionsTests
{
    [Theory]
    [InlineData(0, "Clear sky")]
    [InlineData(3, "Overcast")]
    [InlineData(45, "Fog")]
    [InlineData(61, "Slight rain")]
    [InlineData(95, "Thunderstorm")]
    [InlineData(99, "Thunderstorm with heavy hail")]
    public void Describe_ShouldReturnText_WhenCodeIsKnown(int code, string expected)
    {
        // Act
        var description = WeatherCodeDescriptions.Describe(code);

        // Assert
        description.Should().Be(expected);
    }

    [Theory]
    [InlineData(4)]
    [InlineData(-1)]
    [InlineData(100)]
    public void Describe_ShouldReturnNull_WhenCodeIsUnknown(int code)
    {
        // Act
        var description = WeatherCodeDescriptions.Describe(code);

        // Assert
        description.Should().BeNull();
    }
}
