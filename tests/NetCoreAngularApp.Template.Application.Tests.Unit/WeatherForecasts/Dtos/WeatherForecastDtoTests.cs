using FluentAssertions;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.WeatherForecasts.Dtos;

public class WeatherForecastDtoTests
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
        var dto = new WeatherForecastDto { TemperatureC = temperatureC };

        // Act
        var temperatureF = dto.TemperatureF;

        // Assert
        temperatureF.Should().Be(expectedTemperatureF);
    }
}
