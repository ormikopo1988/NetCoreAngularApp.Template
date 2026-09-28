using System;
using System.Threading.Tasks;
using AwesomeAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using NetCoreAngularApp.Template.Application.Common.Interfaces;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Services;
using NetCoreAngularApp.Template.Domain.Common;
using NetCoreAngularApp.Template.Domain.Constants;
using NSubstitute;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.WeatherForecasts.Services;

public class WeatherForecastServiceValidationTests
{
    private readonly IForecastProvider _forecastProvider = Substitute.For<IForecastProvider>();

    private readonly WeatherForecastService _service;

    public WeatherForecastServiceValidationTests()
    {
        _service = new WeatherForecastService(
            NullLogger<WeatherForecastService>.Instance,
            Substitute.For<IApplicationDbContext>(),
            _forecastProvider,
            new WeatherForecastOptions(),
            TimeProvider.System);
    }

    [Fact]
    public async Task GetAllAsync_ShouldReturnBadRequest_WhenPageSizeExceedsMax()
    {
        // Arrange
        var queryOptions = new WeatherForecastsQuery
        {
            Page = 1,
            PageSize = BasePaginationQuery.MaxPageSize + 1
        };

        // Act
        var result = await _service.GetAllAsync(
            queryOptions,
            TestContext.Current.CancellationToken);

        // Assert
        result.IsError.Should().BeTrue();
        result.Data.Should().BeNull();
        result.EventId.Should().Be(LogEventId.WeatherForecastServiceGetAllInvalidQuery);
        result.Error!.Code.Should().Be(ErrorCode.BadRequest);
        result.Error.Message.Should().Be($"pageSize must be between 1 and {BasePaginationQuery.MaxPageSize}");
    }

    [Fact]
    public async Task GetAllAsync_ShouldReturnBadRequest_WhenLocationExceedsMax()
    {
        // Arrange
        var queryOptions = new WeatherForecastsQuery
        {
            Page = 1,
            PageSize = 10,
            Location = new string('a', 101)
        };

        // Act
        var result = await _service.GetAllAsync(
            queryOptions,
            TestContext.Current.CancellationToken);

        // Assert
        result.IsError.Should().BeTrue();
        result.Data.Should().BeNull();
        result.EventId.Should().Be(LogEventId.WeatherForecastServiceGetAllInvalidQuery);
        result.Error!.Code.Should().Be(ErrorCode.BadRequest);
        result.Error.Message.Should().Be("location must be at most 100 characters");
        _forecastProvider.ReceivedCalls().Should().BeEmpty();
    }
}
