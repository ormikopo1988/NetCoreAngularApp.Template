using System;
using System.Collections.Generic;
using System.Data.Common;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using NetCoreAngularApp.Template.Application.Common.Interfaces;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Mappings;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Models;
using NetCoreAngularApp.Template.Domain.Common;
using NetCoreAngularApp.Template.Domain.Constants;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Services;

public class WeatherForecastService : IWeatherForecastService
{
    private const string UniqueViolationSqlState = "23505";

    private readonly ILogger<WeatherForecastService> _logger;
    private readonly IApplicationDbContext _applicationDbContext;
    private readonly IForecastProvider _forecastProvider;
    private readonly WeatherForecastOptions _options;
    private readonly TimeProvider _timeProvider;

    public WeatherForecastService(
        ILogger<WeatherForecastService> logger,
        IApplicationDbContext applicationDbContext,
        IForecastProvider forecastProvider,
        WeatherForecastOptions options,
        TimeProvider timeProvider)
    {
        _logger = logger;
        _applicationDbContext = applicationDbContext;
        _forecastProvider = forecastProvider;
        _options = options;
        _timeProvider = timeProvider;
    }

    private enum RefreshOutcome
    {
        Refreshed,
        NotFound,
        Failed
    }

    public async Task<IResult<PaginatedList<WeatherForecastDto>>>
        GetAllAsync(
            WeatherForecastsQuery queryOptions,
            CancellationToken ct = default)
    {
        if (queryOptions.Validate() is { } validationError)
        {
            return Results.ValidationFailed<PaginatedList<WeatherForecastDto>>(
                validationError,
                LogEventId.WeatherForecastServiceGetAllInvalidQuery);
        }

        if (queryOptions.ValidateLocation() is { } locationError)
        {
            return Results.ValidationFailed<PaginatedList<WeatherForecastDto>>(
                locationError,
                LogEventId.WeatherForecastServiceGetAllInvalidQuery);
        }

        var key = queryOptions.LocationKey(_options.DefaultLocation);
        var now = _timeProvider.GetUtcNow();

        List<WeatherForecast> weatherForecasts;
        int totalCount;

        try
        {
            var latest = await _applicationDbContext
                .WeatherForecasts
                .AsNoTracking()
                .Where(wf => wf.LocationQuery == key)
                .OrderByDescending(wf => wf.FetchedAt)
                .Select(wf => new { wf.FetchedAt })
                .FirstOrDefaultAsync(ct);

            var stored = latest is not null;

            // Strict <: rows exactly StaleAfterMinutes old are still fresh.
            if (!stored || latest!.FetchedAt < now.AddMinutes(-_options.StaleAfterMinutes))
            {
                var (outcome, error) = await TryRefreshAsync(key, now, ct);

                if (outcome == RefreshOutcome.NotFound && !stored)
                {
                    if (_logger.IsEnabled(LogLevel.Information))
                    {
                        _logger.LogInformation(
                            LogEventId.WeatherForecastServiceLocationNotFound,
                            "No place found for {LocationQuery}",
                            key);
                    }

                    return Results.NotFound<PaginatedList<WeatherForecastDto>>(
                        $"location '{key}' not found",
                        LogEventId.WeatherForecastServiceLocationNotFound);
                }

                if (outcome == RefreshOutcome.Failed && !stored)
                {
                    _logger.LogError(
                        LogEventId.WeatherForecastServiceProviderUnavailable,
                        error,
                        "Weather provider unavailable for {LocationQuery}, nothing stored",
                        key);

                    return Results.Error<PaginatedList<WeatherForecastDto>>(
                        Results.BadGateway(
                            "Weather provider unavailable",
                            LogEventId.WeatherForecastServiceProviderUnavailable));
                }

                if (outcome != RefreshOutcome.Refreshed)
                {
                    _logger.LogWarning(
                        LogEventId.WeatherForecastServiceRefreshFailed,
                        error,
                        "Refresh for {LocationQuery} failed ({Outcome}), serving stale",
                        key,
                        outcome);
                }
            }

            var offset = await _applicationDbContext
                .WeatherForecasts
                .AsNoTracking()
                .Where(wf => wf.LocationQuery == key)
                .OrderByDescending(wf => wf.FetchedAt)
                .Select(wf => wf.UtcOffsetSeconds)
                .FirstOrDefaultAsync(ct) ?? 0;

            // "Today" is the place's local date, not the server's.
            var today = DateOnly.FromDateTime(now.UtcDateTime.AddSeconds(offset));

            var query = _applicationDbContext
                .WeatherForecasts
                .AsNoTracking()
                .Where(wf => wf.LocationQuery == key && wf.Date >= today)
                .OrderBy(wf => wf.Date);

            totalCount = await query.CountAsync(ct);

            weatherForecasts = await query
                .Skip((queryOptions.Page - 1) * queryOptions.PageSize)
                .Take(queryOptions.PageSize)
                .ToListAsync(ct);
        }
        catch (Exception ex)
        {
            _logger.LogError(
                LogEventId.WeatherForecastServiceGetAllFailed,
                ex,
                "Unable to retrieve WeatherForecasts, error: {Error}",
                ex.Message);

            return Results.
                InternalServerError<PaginatedList<WeatherForecastDto>>(
                    ex,
                    LogEventId.WeatherForecastServiceGetAllFailed);
        }

        return Results.Ok(
            new PaginatedList<WeatherForecastDto>
            {
                Items = weatherForecasts
                    .ToWeatherForecastDtos(ct),
                Page = queryOptions.Page,
                PageSize = queryOptions.PageSize,
                Total = totalCount
            });
    }

    private async Task<(RefreshOutcome Outcome, Exception? Error)> TryRefreshAsync(
        string key,
        DateTimeOffset now,
        CancellationToken ct)
    {
        // Load before calling out: rows another writer inserts meanwhile are not ours
        // to delete, so they collide on the unique index instead.
        var existing = await _applicationDbContext
            .WeatherForecasts
            .Where(wf => wf.LocationQuery == key)
            .ToListAsync(ct);

        GeocodedPlace? place;
        ForecastResult forecast;

        try
        {
            place = await _forecastProvider.GeocodeAsync(key, ct);

            if (place is null)
            {
                return (RefreshOutcome.NotFound, null);
            }

            forecast = await _forecastProvider.GetDailyForecastAsync(
                place.Latitude,
                place.Longitude,
                WeatherForecastOptions.ForecastDays,
                ct);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            return (RefreshOutcome.Failed, ex);
        }

        _applicationDbContext.WeatherForecasts.RemoveRange(existing);

        _applicationDbContext.WeatherForecasts.AddRange(
            forecast.Days.Select(d => new WeatherForecast
            {
                Date = d.Date,
                TemperatureC = (int)Math.Round(d.TemperatureMaxC),
                Summary = WeatherCodeDescriptions.Describe(d.WeatherCode),
                Location = place.Name,
                LocationQuery = key,
                FetchedAt = now,
                UtcOffsetSeconds = forecast.UtcOffsetSeconds
            }));

        try
        {
            await _applicationDbContext.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (
            ex is DbUpdateConcurrencyException ||
            ex.InnerException is DbException { SqlState: UniqueViolationSqlState })
        {
            if (_logger.IsEnabled(LogLevel.Information))
            {
                _logger.LogInformation(
                    LogEventId.WeatherForecastServiceConcurrentRefresh,
                    ex,
                    "Concurrent refresh for {LocationQuery}, serving stored rows",
                    key);
            }
        }

        return (RefreshOutcome.Refreshed, null);
    }
}
