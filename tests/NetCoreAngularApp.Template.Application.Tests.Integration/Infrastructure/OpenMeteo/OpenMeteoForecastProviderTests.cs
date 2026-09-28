using System;
using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using AwesomeAssertions;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Infrastructure.OpenMeteo;

namespace NetCoreAngularApp.Template.Application.Tests.Integration.Infrastructure.OpenMeteo;

public class OpenMeteoForecastProviderTests
{
    private const string ValidForecastJson = """
        {
          "latitude": 38.0,
          "longitude": 23.75,
          "utc_offset_seconds": 10800,
          "timezone": "Europe/Athens",
          "daily": {
            "time": ["2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"],
            "temperature_2m_max": [21.3, 22.5, -0.6, 19.0, 18.4, 25.1, 23.0],
            "weather_code": [0, 3, 61, 45, 95, 2, 99]
          }
        }
        """;

    [Fact]
    public async Task GeocodeAsync_ShouldReturnFirstResult_WhenSeveralPresent()
    {
        // Arrange
        const string json = """
            {
              "results": [
                { "name": "Athens", "latitude": 37.98376, "longitude": 23.72784, "country": "Greece" },
                { "name": "Athens", "latitude": 33.96095, "longitude": -83.37794, "country": "United States", "admin1": "Georgia" }
              ],
              "generationtime_ms": 0.5
            }
            """;
        using var handler = new StubHttpMessageHandler(HttpStatusCode.OK, json);
        using var client = new HttpClient(handler);
        var sut = new OpenMeteoForecastProvider(client);

        // Act
        var place = await sut.GeocodeAsync("Athens", TestContext.Current.CancellationToken);

        // Assert
        place.Should().Be(new GeocodedPlace("Athens", 37.98376, 23.72784));
        handler.RequestUri!.Query.Should().Contain("count=1");
    }

    [Fact]
    public async Task GeocodeAsync_ShouldReturnNull_WhenResultsKeyAbsent()
    {
        // Arrange
        using var handler = new StubHttpMessageHandler(HttpStatusCode.OK, """{"generationtime_ms":0.5}""");
        using var client = new HttpClient(handler);
        var sut = new OpenMeteoForecastProvider(client);

        // Act
        var place = await sut.GeocodeAsync("zzqxqzzq", TestContext.Current.CancellationToken);

        // Assert
        place.Should().BeNull();
    }

    [Fact]
    public async Task GeocodeAsync_ShouldEscapeName_WhenNameHasQueryCharacters()
    {
        // Arrange
        using var handler = new StubHttpMessageHandler(HttpStatusCode.OK, """{"generationtime_ms":0.5}""");
        using var client = new HttpClient(handler);
        var sut = new OpenMeteoForecastProvider(client);

        // Act
        await sut.GeocodeAsync("PARIS&count=100", TestContext.Current.CancellationToken);

        // Assert
        var query = handler.RequestUri!.Query;
        query.Should().Contain("name=PARIS%26count%3D100");
        Regex.Count(query, "count=").Should().Be(1);
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldMapAllDays_WhenResponseValid()
    {
        // Arrange
        using var handler = new StubHttpMessageHandler(HttpStatusCode.OK, ValidForecastJson);
        using var client = new HttpClient(handler);
        var sut = new OpenMeteoForecastProvider(client);

        // Act
        var result = await sut.GetDailyForecastAsync(
            37.98376, 23.72784, 7, TestContext.Current.CancellationToken);

        // Assert
        result.UtcOffsetSeconds.Should().Be(10800);
        result.Days.Should().Equal(
            new DailyForecast(new DateOnly(2026, 9, 28), 21.3, 0),
            new DailyForecast(new DateOnly(2026, 9, 29), 22.5, 3),
            new DailyForecast(new DateOnly(2026, 9, 30), -0.6, 61),
            new DailyForecast(new DateOnly(2026, 10, 1), 19.0, 45),
            new DailyForecast(new DateOnly(2026, 10, 2), 18.4, 95),
            new DailyForecast(new DateOnly(2026, 10, 3), 25.1, 2),
            new DailyForecast(new DateOnly(2026, 10, 4), 23.0, 99));

        var query = handler.RequestUri!.Query;
        query.Should().Contain("forecast_days=7");
        query.Should().Contain("daily=temperature_2m_max,weather_code");
        query.Should().Contain("timezone=auto");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldThrow_WhenArraysDifferInLength()
    {
        await AssertThrowsAsync<FormatException>(
            HttpStatusCode.OK,
            """{"utc_offset_seconds":0,"daily":{"time":["2026-09-28","2026-09-29"],"temperature_2m_max":[1.0],"weather_code":[0,0]}}""");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldThrow_WhenTemperatureIsNull()
    {
        await AssertThrowsAsync<FormatException>(
            HttpStatusCode.OK,
            """{"utc_offset_seconds":0,"daily":{"time":["2026-09-28"],"temperature_2m_max":[null],"weather_code":[0]}}""");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldThrow_WhenWeatherCodeIsNull()
    {
        await AssertThrowsAsync<FormatException>(
            HttpStatusCode.OK,
            """{"utc_offset_seconds":0,"daily":{"time":["2026-09-28"],"temperature_2m_max":[1.0],"weather_code":[null]}}""");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldThrow_WhenDateRepeats()
    {
        await AssertThrowsAsync<FormatException>(
            HttpStatusCode.OK,
            """{"utc_offset_seconds":0,"daily":{"time":["2026-09-28","2026-09-28"],"temperature_2m_max":[1.0,2.0],"weather_code":[0,0]}}""");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldThrow_WhenDailyMissing()
    {
        await AssertThrowsAsync<FormatException>(HttpStatusCode.OK, "{}");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldThrow_WhenStatusIsBadRequest()
    {
        await AssertThrowsAsync<HttpRequestException>(
            HttpStatusCode.BadRequest,
            """{"reason":"Latitude must be in range of -90 to 90°. Given: 999.0.","error":true}""");
    }

    [Fact]
    public async Task GetDailyForecastAsync_ShouldFormatCoordinatesInvariantly_WhenCultureUsesComma()
    {
        // Arrange
        using var handler = new StubHttpMessageHandler(HttpStatusCode.OK, ValidForecastJson);
        using var client = new HttpClient(handler);
        var sut = new OpenMeteoForecastProvider(client);
        var originalCulture = CultureInfo.CurrentCulture;

        try
        {
            CultureInfo.CurrentCulture = new CultureInfo("el-GR");

            // Act
            await sut.GetDailyForecastAsync(
                37.98376, 23.72784, 7, TestContext.Current.CancellationToken);
        }
        finally
        {
            CultureInfo.CurrentCulture = originalCulture;
        }

        // Assert
        var query = handler.RequestUri!.Query;
        query.Should().Contain("latitude=37.98376");
        query.Should().NotContain("37,98376");
    }

    private static async Task AssertThrowsAsync<TException>(HttpStatusCode status, string json)
        where TException : Exception
    {
        // Arrange
        using var handler = new StubHttpMessageHandler(status, json);
        using var client = new HttpClient(handler);
        var sut = new OpenMeteoForecastProvider(client);

        // Act
        var act = () => sut.GetDailyForecastAsync(
            37.98376, 23.72784, 7, TestContext.Current.CancellationToken);

        // Assert
        await act.Should().ThrowExactlyAsync<TException>();
    }
}
