using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;

namespace NetCoreAngularApp.Template.Application.Tests.Integration;

// Swapped in for the Open-Meteo provider by the assembly fixture; records every call.
public sealed class FakeForecastProvider : IForecastProvider
{
    public Func<string, CancellationToken, Task<GeocodedPlace?>> OnGeocode { get; set; } =
        (_, _) => NotConfigured<GeocodedPlace?>();

    public Func<double, double, int, CancellationToken, Task<ForecastResult>> OnForecast { get; set; } =
        (_, _, _, _) => NotConfigured<ForecastResult>();

    public List<string> GeocodeNames { get; } = [];

    public List<(double Latitude, double Longitude, int Days)> ForecastArgs { get; } = [];

    public int GeocodeCalls => GeocodeNames.Count;

    public int ForecastCalls => ForecastArgs.Count;

    public void Reset()
    {
        GeocodeNames.Clear();
        ForecastArgs.Clear();
        OnGeocode = (_, _) => NotConfigured<GeocodedPlace?>();
        OnForecast = (_, _, _, _) => NotConfigured<ForecastResult>();
    }

    public Task<GeocodedPlace?> GeocodeAsync(
        string name,
        CancellationToken ct = default)
    {
        GeocodeNames.Add(name);

        return OnGeocode(name, ct);
    }

    public Task<ForecastResult> GetDailyForecastAsync(
        double latitude,
        double longitude,
        int days,
        CancellationToken ct = default)
    {
        ForecastArgs.Add((latitude, longitude, days));

        return OnForecast(latitude, longitude, days, ct);
    }

    private static Task<T> NotConfigured<T>() =>
        throw new InvalidOperationException("FakeForecastProvider not configured");
}
