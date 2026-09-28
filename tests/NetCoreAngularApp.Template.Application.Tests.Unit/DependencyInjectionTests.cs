using System;
using System.Collections.Generic;
using AwesomeAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NetCoreAngularApp.Template.Application.WeatherForecasts;

namespace NetCoreAngularApp.Template.Application.Tests.Unit;

public class DependencyInjectionTests
{
    public static IEnumerable<object?[]> InvalidOptions =>
    [
        ["", 60],
        [new string('a', 101), 60],
        ["Athens", 0]
    ];

    [Fact]
    public void AddApplication_ShouldBindOptions_WhenSectionPresent()
    {
        // Arrange
        var configuration = BuildConfiguration(new Dictionary<string, string?>
        {
            ["WeatherForecasts:DefaultLocation"] = "Paris",
            ["WeatherForecasts:StaleAfterMinutes"] = "5"
        });

        // Act
        var options = new ServiceCollection()
            .AddApplication(configuration)
            .BuildServiceProvider()
            .GetRequiredService<WeatherForecastOptions>();

        // Assert
        options.DefaultLocation.Should().Be("Paris");
        options.StaleAfterMinutes.Should().Be(5);
    }

    [Fact]
    public void AddApplication_ShouldUseDefaults_WhenSectionAbsent()
    {
        // Arrange
        var configuration = BuildConfiguration([]);

        // Act
        var options = new ServiceCollection()
            .AddApplication(configuration)
            .BuildServiceProvider()
            .GetRequiredService<WeatherForecastOptions>();

        // Assert
        options.DefaultLocation.Should().Be("Athens");
        options.StaleAfterMinutes.Should().Be(60);
    }

    [Theory]
    [MemberData(nameof(InvalidOptions))]
    public void AddApplication_ShouldThrow_WhenOptionsInvalid(string defaultLocation, int staleAfterMinutes)
    {
        // Arrange
        var configuration = BuildConfiguration(new Dictionary<string, string?>
        {
            ["WeatherForecasts:DefaultLocation"] = defaultLocation,
            ["WeatherForecasts:StaleAfterMinutes"] = staleAfterMinutes.ToString(System.Globalization.CultureInfo.InvariantCulture)
        });

        // Act
        var act = () => new ServiceCollection().AddApplication(configuration);

        // Assert
        act.Should().Throw<InvalidOperationException>();
    }

    private static IConfiguration BuildConfiguration(Dictionary<string, string?> values) =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(values)
            .Build();
}
