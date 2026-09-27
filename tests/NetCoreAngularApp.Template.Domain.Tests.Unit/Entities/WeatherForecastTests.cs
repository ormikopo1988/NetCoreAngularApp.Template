using AwesomeAssertions;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Domain.Tests.Unit.Entities;

public class WeatherForecastTests
{
    [Theory]
    [InlineData(100, 212)]
    [InlineData(-5, 23)]
    [InlineData(0, 32)]
    [InlineData(-40, -40)]
    [InlineData(37, 99)]
    public void TemperatureF_ShouldConvertFromCelsius_RoundedToNearest(
        int temperatureC, int expectedTemperatureF)
    {
        // Arrange
        var forecast = new WeatherForecast { TemperatureC = temperatureC };

        // Act
        var temperatureF = forecast.TemperatureF;

        // Assert
        temperatureF.Should().Be(expectedTemperatureF);
    }
}
