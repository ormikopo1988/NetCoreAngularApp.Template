using FluentAssertions;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Domain.Tests.Unit.Entities;

public class WeatherForecastTests
{
    private readonly WeatherForecast _sut = new();

    [Theory]
    [InlineData(0, 32)]
    [InlineData(12, 54)]
    [InlineData(20, 68)]
    [InlineData(100, 212)]
    [InlineData(-10, 14)]
    [InlineData(-40, -40)]
    public void TemperatureF_ShouldBeDerivedFromTemperatureC_WhenTemperatureCIsSet(
        int temperatureC, int expectedTemperatureF)
    {
        // Arrange
        _sut.TemperatureC = temperatureC;

        // Act
        var temperatureF = _sut.TemperatureF;

        // Assert
        temperatureF.Should().Be(expectedTemperatureF);
    }

    [Fact]
    public void TemperatureF_ShouldFollowTemperatureC_WhenTemperatureCChanges()
    {
        // Arrange
        _sut.TemperatureC = 0;

        // Act
        _sut.TemperatureC = 100;

        // Assert
        _sut.TemperatureF.Should().Be(212);
    }
}
