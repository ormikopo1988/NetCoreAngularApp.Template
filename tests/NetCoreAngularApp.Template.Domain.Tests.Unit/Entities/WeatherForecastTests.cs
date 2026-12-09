using FluentAssertions;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Domain.Tests.Unit.Entities;

public class WeatherForecastTests
{
    private readonly WeatherForecast _sut = new();

    [Theory]
    [InlineData(0, 32)]
    [InlineData(100, 211)]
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
        _sut.TemperatureF.Should().Be(211);
    }

    [Fact]
    public void IsFreezing_ShouldBeTrue_WhenTemperatureCIsBelowZero()
    {
        // Arrange
        _sut.TemperatureC = -5;

        // Act
        var isFreezing = _sut.IsFreezing;

        // Assert
        isFreezing.Should().BeTrue();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(30)]
    public void IsFreezing_ShouldBeFalse_WhenTemperatureCIsZeroOrAbove(int temperatureC)
    {
        // Arrange
        _sut.TemperatureC = temperatureC;

        // Act
        var isFreezing = _sut.IsFreezing;

        // Assert
        isFreezing.Should().BeFalse();
    }
}
