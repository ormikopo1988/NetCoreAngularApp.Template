using System.Threading.Tasks;
using AwesomeAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using NetCoreAngularApp.Template.Application.Common.Interfaces;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Services;
using NetCoreAngularApp.Template.Domain.Common;
using NetCoreAngularApp.Template.Domain.Constants;
using NSubstitute;

namespace NetCoreAngularApp.Template.Application.Tests.Unit.WeatherForecasts.Services;

public class WeatherForecastServiceValidationTests
{
    [Fact]
    public async Task GetAllAsync_ShouldReturnBadRequest_WhenPageSizeExceedsMax()
    {
        // Arrange
        var service = new WeatherForecastService(
            NullLogger<WeatherForecastService>.Instance,
            Substitute.For<IApplicationDbContext>());

        var queryOptions = new BasePaginationQuery
        {
            Page = 1,
            PageSize = BasePaginationQuery.MaxPageSize + 1
        };

        // Act
        var result = await service.GetAllAsync(
            queryOptions,
            TestContext.Current.CancellationToken);

        // Assert
        result.IsError.Should().BeTrue();
        result.Data.Should().BeNull();
        result.EventId.Should().Be(LogEventId.WeatherForecastServiceGetAllInvalidQuery);
        result.Error!.Code.Should().Be(ErrorCode.BadRequest);
        result.Error.Message.Should().Be($"pageSize must be between 1 and {BasePaginationQuery.MaxPageSize}");
    }
}
