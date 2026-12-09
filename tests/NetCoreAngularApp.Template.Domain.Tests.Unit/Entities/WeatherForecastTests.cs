using FluentAssertions;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Domain.Tests.Unit.Entities;

public class WeatherForecastTests
{
    [Theory]
    [InlineData(0, 32)]
    [InlineData(100, 211)]
    public void TemperatureF_ShouldBeDerivedFromTemperatureC_WhenTemperatureCIsSet(
        int temperatureC, int expectedTemperatureF)
    {
        // Arrange
        var forecast = new WeatherForecast { TemperatureC = temperatureC };

        // Act
        var temperatureF = forecast.TemperatureF;

        // Assert
        temperatureF.Should().Be(expectedTemperatureF);
    }

    [Fact]
    public void TemperatureF_ShouldFollowTemperatureC_WhenTemperatureCChanges()
    {
        // Arrange
        var forecast = new WeatherForecast { TemperatureC = 0 };

        // Act
        forecast.TemperatureC = 100;

        // Assert
        forecast.TemperatureF.Should().Be(211);
    }
}
