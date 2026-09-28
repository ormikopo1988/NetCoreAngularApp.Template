using System;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Models;
using NetCoreAngularApp.Template.Domain.Common;
using NetCoreAngularApp.Template.Domain.Constants;
using NetCoreAngularApp.Template.Domain.Entities;
using NetCoreAngularApp.Template.Persistence;

namespace NetCoreAngularApp.Template.Application.Tests.Integration.WeatherForecasts.Services;

public class WeatherForecastServiceTests : TestBase, IAsyncLifetime
{
    private const int AthensOffset = 10800;

    private static readonly DateTimeOffset Now = new(2026, 9, 28, 9, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Yesterday = new(2026, 9, 27);
    private static readonly DateOnly Today = new(2026, 9, 28);
    private static readonly DateOnly Tomorrow = new(2026, 9, 29);

    private static readonly GeocodedPlace Athens = new("Athens", 37.98376, 23.72784);

    private static readonly ForecastResult AthensForecast = new(
        AthensOffset,
        [
            new(new DateOnly(2026, 9, 28), 30.6, 61),
            new(new DateOnly(2026, 9, 29), -0.6, 0),
            new(new DateOnly(2026, 9, 30), 22.5, 3),
            new(new DateOnly(2026, 10, 1), 23.5, 45),
            new(new DateOnly(2026, 10, 2), 10.0, 95),
            new(new DateOnly(2026, 10, 3), 11.0, 99),
            new(new DateOnly(2026, 10, 4), 12.0, 4)
        ]);

    private readonly IWeatherForecastService _sut;
    private readonly FakeForecastProvider _provider;
    private readonly SettableTimeProvider _clock;
    private readonly CancellationToken _ct = TestContext.Current.CancellationToken;

    public WeatherForecastServiceTests(NetCoreAngularAppTemplateFixture fixture)
        : base(fixture)
    {
        _provider = Services.GetRequiredService<FakeForecastProvider>();
        _provider.Reset();
        _provider.OnGeocode = (_, _) => Task.FromResult<GeocodedPlace?>(Athens);
        _provider.OnForecast = (_, _, _, _) => Task.FromResult(AthensForecast);

        _clock = Services.GetRequiredService<SettableTimeProvider>();
        _clock.Now = Now;

        _sut = Services.GetRequiredService<IWeatherForecastService>();
    }

    [Fact]
    public async Task GetAllAsync_ShouldFetchAndStore_WhenNothingStored()
    {
        // Arrange
        Services.GetRequiredService<IForecastProvider>().Should().BeOfType<FakeForecastProvider>();

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);
        var second = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Should().HaveCount(7);
        Page(result).Items.Should().AllSatisfy(i => i.Location.Should().Be("Athens"));
        _provider.GeocodeNames.Should().Equal("ATHENS");
        _provider.ForecastArgs.Should().Equal((37.98376, 23.72784, 7));

        var rows = await StoredRowsAsync("ATHENS");
        rows.Should().HaveCount(7);
        rows.Should().AllSatisfy(r =>
        {
            r.FetchedAt.Should().Be(Now);
            r.UtcOffsetSeconds.Should().Be(AthensOffset);
        });

        Page(second).Items.Should().HaveCount(7);
        _provider.ForecastCalls.Should().Be(1);
    }

    [Fact]
    public async Task GetAllAsync_ShouldServeStored_WhenFresh()
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddMinutes(-10), AthensOffset, (Today, 5), (Tomorrow, 6));

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Select(i => (i.Date, i.TemperatureC)).Should().Equal((Today, 5), (Tomorrow, 6));
        _provider.GeocodeCalls.Should().Be(0);
        _provider.ForecastCalls.Should().Be(0);
    }

    [Fact]
    public async Task GetAllAsync_ShouldReplaceRows_WhenStale()
    {
        // Arrange
        await SeedAsync(
            "ATHENS",
            "Athens",
            Now.AddHours(-2),
            AthensOffset,
            [.. AthensForecast.Days.Select(d => (d.Date, 1))]);

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Select(i => i.TemperatureC).Should().Equal(31, -1, 22, 24, 10, 11, 12);
        Page(result).Items.Select(i => i.Summary).Should().Equal(
            "Slight rain", "Clear sky", "Overcast", "Fog", "Thunderstorm", "Thunderstorm with heavy hail", null);

        var rows = await StoredRowsAsync("ATHENS");
        rows.Should().HaveCount(7);
        rows.Should().AllSatisfy(r => r.FetchedAt.Should().Be(Now));
        rows.Should().NotContain(r => r.TemperatureC == 1);
    }

    [Theory]
    [MemberData(nameof(RefreshFailures))]
    public async Task GetAllAsync_ShouldServeStale_WhenRefreshFails(string exceptionType, bool fromGeocode)
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddHours(-2), AthensOffset, (Today, 5), (Tomorrow, 6));
        var before = await StoredRowsAsync("ATHENS");
        FailRefresh(exceptionType, fromGeocode);

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Select(i => (i.Date, i.TemperatureC)).Should().Equal((Today, 5), (Tomorrow, 6));
        (fromGeocode ? _provider.GeocodeCalls : _provider.ForecastCalls).Should().BeGreaterThanOrEqualTo(1);

        var after = await StoredRowsAsync("ATHENS");
        after.Select(r => (r.Id, r.TemperatureC)).Should().BeEquivalentTo(before.Select(r => (r.Id, r.TemperatureC)));
    }

    [Theory]
    [MemberData(nameof(RefreshFailures))]
    public async Task GetAllAsync_ShouldReturnBadGateway_WhenRefreshFailsAndNothingStored(string exceptionType, bool fromGeocode)
    {
        // Arrange
        FailRefresh(exceptionType, fromGeocode);

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Failure(result).Code.Should().Be(ErrorCode.BadGateway);
        result.EventId.Should().Be(LogEventId.WeatherForecastServiceProviderUnavailable);
        Failure(result).Message.Should().Be("Weather provider unavailable");
        (await StoredRowsAsync("ATHENS")).Should().BeEmpty();
    }

    [Fact]
    public async Task GetAllAsync_ShouldReturnNotFound_WhenGeocodingFindsNothingAndNothingStored()
    {
        // Arrange
        _provider.OnGeocode = (_, _) => Task.FromResult<GeocodedPlace?>(null);

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Failure(result).Code.Should().Be(ErrorCode.NotFound);
        result.EventId.Should().Be(LogEventId.WeatherForecastServiceLocationNotFound);
        _provider.ForecastCalls.Should().Be(0);
        (await StoredRowsAsync("ATHENS")).Should().BeEmpty();
    }

    [Fact]
    public async Task GetAllAsync_ShouldExcludePastDaysInOrder_WhenYesterdayStored()
    {
        // Arrange
        await SeedAsync(
            "ATHENS", "Athens", Now.AddMinutes(-10), AthensOffset, (Tomorrow, 2), (Yesterday, 0), (Today, 1));

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Select(i => i.Date).Should().Equal(Today, Tomorrow);
        Page(result).Total.Should().Be(2);
    }

    [Fact]
    public async Task GetAllAsync_ShouldReuseStoredRows_WhenLocationDiffersOnlyByCaseWhitespaceOrZeroWidth()
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddMinutes(-10), AthensOffset, (Today, 5), (Tomorrow, 6));

        // Act
        var padded = await _sut.GetAllAsync(Query(" athens "), _ct);
        var zeroWidth = await _sut.GetAllAsync(Query("Athens​"), _ct);

        // Assert
        Page(padded).Items.Should().HaveCount(2);
        Page(zeroWidth).Items.Should().HaveCount(2);
        _provider.GeocodeCalls.Should().Be(0);
        _provider.ForecastCalls.Should().Be(0);
    }

    [Fact]
    public async Task GetAllAsync_ShouldServeOtherWriterRows_WhenConcurrentRefreshConflicts()
    {
        // Arrange
        _provider.OnForecast = async (_, _, _, ct) =>
        {
            using var scope = Services.CreateScope();
            var otherWriter = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            otherWriter.WeatherForecasts.AddRange(AthensForecast.Days.Select(d => Row("ATHENS", "Athens", Now, AthensOffset, d.Date, 99)));
            await otherWriter.SaveChangesAsync(ct);

            return AthensForecast;
        };

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Should().HaveCount(7);
        Page(result).Items.Should().AllSatisfy(i => i.TemperatureC.Should().Be(99));

        var rows = await StoredRowsAsync("ATHENS");
        rows.Should().HaveCount(7);
        rows.Should().NotContain(r => r.TemperatureC == 31);
    }

    [Fact]
    public async Task GetAllAsync_ShouldPaginate_WhenItemsExceedPageSize()
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddMinutes(-10), AthensOffset, (Today, 5), (Tomorrow, 6));

        // Act
        var first = await _sut.GetAllAsync(Query(page: 1, pageSize: 1), _ct);
        var second = await _sut.GetAllAsync(Query(page: 2, pageSize: 1), _ct);

        // Assert
        Page(first).Items.Select(i => i.Date).Should().Equal(Today);
        Page(first).HasNextPage.Should().BeTrue();
        Page(first).Total.Should().Be(2);
        Page(second).Items.Select(i => i.Date).Should().Equal(Tomorrow);
    }

    [Fact]
    public async Task GetAllAsync_ShouldReturnOnlyRequestedPlace_WhenTwoPlacesStored()
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddMinutes(-10), AthensOffset, (Today, 5), (Tomorrow, 6));
        await SeedAsync("PARIS", "Paris", Now.AddMinutes(-10), 7200, (Yesterday, 1), (Today, 2), (Tomorrow, 3));

        // Act
        var result = await _sut.GetAllAsync(Query("Paris"), _ct);

        // Assert
        Page(result).Total.Should().Be(2);
        Page(result).Items.Should().AllSatisfy(i => i.Location.Should().Be("Paris"));
    }

    [Fact]
    public async Task GetAllAsync_ShouldReturnEmpty_WhenRefreshFailsAndOnlyPastRowsStored()
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddHours(-2), AthensOffset, (Yesterday.AddDays(-1), 1), (Yesterday, 2));
        FailRefresh(nameof(HttpRequestException), fromGeocode: true);

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Should().BeEmpty();
        Page(result).Total.Should().Be(0);
    }

    [Fact]
    public async Task GetAllAsync_ShouldServeStale_WhenGeocodingFindsNothingButRowsStored()
    {
        // Arrange
        await SeedAsync("ATHENS", "Athens", Now.AddHours(-2), AthensOffset, (Today, 5), (Tomorrow, 6));
        _provider.OnGeocode = (_, _) => Task.FromResult<GeocodedPlace?>(null);

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Select(i => (i.Date, i.TemperatureC)).Should().Equal((Today, 5), (Tomorrow, 6));
        _provider.ForecastCalls.Should().Be(0);
    }

    [Theory]
    [InlineData("2026-09-28T02:00:00Z", -14400, "2026-09-27,2026-09-28")]
    [InlineData("2026-09-27T22:00:00Z", 10800, "2026-09-28")]
    public async Task GetAllAsync_ShouldUsePlaceLocalToday_WhenOffsetShiftsDate(
        string clock,
        int offset,
        string expectedDates)
    {
        // Arrange
        _clock.Now = DateTimeOffset.Parse(clock, CultureInfo.InvariantCulture);
        await SeedAsync("ATHENS", "Athens", _clock.Now.AddMinutes(-10), offset, (Yesterday, 1), (Today, 2));

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Select(i => i.Date).Should().Equal(
            expectedDates.Split(',').Select(d => DateOnly.Parse(d, CultureInfo.InvariantCulture)));
    }

    [Theory]
    [InlineData(new long[] { 3_600_000_000 }, 0)]
    [InlineData(new long[] { 3_600_000_001 }, 1)]
    [InlineData(new long[] { 7_200_000_000, 300_000_000 }, 0)]
    public async Task GetAllAsync_ShouldRefreshOnlyWhenOlderThanStaleAge(long[] agesInMicroseconds, int expectedForecastCalls)
    {
        // Arrange
        var date = Today;
        foreach (var age in agesInMicroseconds)
        {
            await SeedAsync("ATHENS", "Athens", Now.AddMicroseconds(-age), AthensOffset, (date, 5));
            date = date.AddDays(1);
        }

        // Act
        var result = await _sut.GetAllAsync(Query(), _ct);

        // Assert
        Page(result).Items.Should().NotBeEmpty();
        _provider.ForecastCalls.Should().Be(expectedForecastCalls);
    }

    public static TheoryData<string, bool> RefreshFailures()
    {
        var data = new TheoryData<string, bool>();
        foreach (var type in new[]
        {
            nameof(HttpRequestException),
            nameof(TaskCanceledException),
            nameof(JsonException),
            nameof(FormatException),
            nameof(TimeoutException)
        })
        {
            data.Add(type, true);
            data.Add(type, false);
        }

        return data;
    }

    public ValueTask InitializeAsync()
    {
        return ValueTask.CompletedTask;
    }

    public async ValueTask DisposeAsync()
    {
        // ExecuteDelete bypasses rows left tracked as Added by a failed save.
        await DbContext
            .WeatherForecasts
            .ExecuteDeleteAsync(TestContext.Current.CancellationToken);
    }

    private static PaginatedList<WeatherForecastDto> Page(IResult<PaginatedList<WeatherForecastDto>> result)
    {
        result.IsError.Should().BeFalse();
        result.Data.Should().NotBeNull();

        return result.Data;
    }

    private static Error Failure(IResult<PaginatedList<WeatherForecastDto>> result)
    {
        result.IsError.Should().BeTrue();
        result.Error.Should().NotBeNull();

        return result.Error;
    }

    private static WeatherForecastsQuery Query(string? location = null, int page = 1, int pageSize = 10) =>
        new() { Page = page, PageSize = pageSize, Location = location };

    private static WeatherForecast Row(
        string key, string location, DateTimeOffset fetchedAt, int offset, DateOnly date, int temperatureC) =>
        new()
        {
            Date = date,
            TemperatureC = temperatureC,
            Location = location,
            LocationQuery = key,
            FetchedAt = fetchedAt,
            UtcOffsetSeconds = offset
        };

    private static Exception CreateException(string type) => type switch
    {
        nameof(HttpRequestException) => new HttpRequestException("upstream 503"),
        nameof(TaskCanceledException) => new TaskCanceledException("upstream timeout"),
        nameof(JsonException) => new JsonException("bad json"),
        nameof(FormatException) => new FormatException("bad shape"),
        nameof(TimeoutException) => new TimeoutException("resilience timeout"),
        _ => throw new ArgumentOutOfRangeException(nameof(type), type, null)
    };

    private void FailRefresh(string exceptionType, bool fromGeocode)
    {
        var exception = CreateException(exceptionType);

        if (fromGeocode)
        {
            _provider.OnGeocode = (_, _) => Task.FromException<GeocodedPlace?>(exception);
        }
        else
        {
            _provider.OnForecast = (_, _, _, _) => Task.FromException<ForecastResult>(exception);
        }
    }

    private async Task SeedAsync(
        string key,
        string location,
        DateTimeOffset fetchedAt,
        int offset,
        params (DateOnly Date, int TemperatureC)[] days)
    {
        DbContext.WeatherForecasts.AddRange(
            days.Select(d => Row(key, location, fetchedAt, offset, d.Date, d.TemperatureC)));

        await DbContext.SaveChangesAsync(_ct);

        DbContext.ChangeTracker.Clear();
    }

    private Task<WeatherForecast[]> StoredRowsAsync(string key) =>
        DbContext.WeatherForecasts
            .AsNoTracking()
            .Where(wf => wf.LocationQuery == key)
            .OrderBy(wf => wf.Date)
            .ToArrayAsync(_ct);
}
