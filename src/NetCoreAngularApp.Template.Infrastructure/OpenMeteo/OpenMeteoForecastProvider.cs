using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Net.Http;
using System.Net.Http.Json;
using System.Threading;
using System.Threading.Tasks;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;

namespace NetCoreAngularApp.Template.Infrastructure.OpenMeteo;

public class OpenMeteoForecastProvider(HttpClient httpClient) : IForecastProvider
{
    [SuppressMessage("Major Code Smell", "S1075:URIs should not be hardcoded", Justification = "Fixed upstream hosts by design: no caller-controlled outbound URL.")]
    private const string GeocodingUrl = "https://geocoding-api.open-meteo.com/v1/search";

    [SuppressMessage("Major Code Smell", "S1075:URIs should not be hardcoded", Justification = "Fixed upstream hosts by design: no caller-controlled outbound URL.")]
    private const string ForecastUrl = "https://api.open-meteo.com/v1/forecast";

    public async Task<GeocodedPlace?> GeocodeAsync(
        string name,
        CancellationToken ct = default)
    {
        var uri = new Uri(
            $"{GeocodingUrl}?name={Uri.EscapeDataString(name)}&count=1&language=en&format=json");

        using var response = await httpClient.GetAsync(uri, ct);

        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<GeocodingResponse>(ct);

        // No match: the API omits "results" rather than returning an empty array.
        if (body?.Results is not { Count: > 0 } results)
        {
            return null;
        }

        var first = results[0];

        if (first.Name is null ||
            first.Latitude is not { } latitude ||
            first.Longitude is not { } longitude)
        {
            throw new FormatException("Geocoding result is missing name or coordinates.");
        }

        return new GeocodedPlace(first.Name, latitude, longitude);
    }

    public async Task<ForecastResult> GetDailyForecastAsync(
        double latitude,
        double longitude,
        int days,
        CancellationToken ct = default)
    {
        var uri = new Uri(string.Create(
            CultureInfo.InvariantCulture,
            $"{ForecastUrl}?latitude={latitude}&longitude={longitude}&daily=temperature_2m_max,weather_code&timezone=auto&forecast_days={days}"));

        using var response = await httpClient.GetAsync(uri, ct);

        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<ForecastResponse>(ct);

        if (body?.Daily is not { Time: { } time, TemperatureMax: { } maxima, WeatherCode: { } codes } ||
            body.UtcOffsetSeconds is not { } utcOffsetSeconds)
        {
            throw new FormatException("Forecast response is missing daily data or utc_offset_seconds.");
        }

        if (maxima.Length != time.Length || codes.Length != time.Length)
        {
            throw new FormatException("Forecast daily arrays differ in length.");
        }

        var forecasts = new List<DailyForecast>(time.Length);
        var dates = new HashSet<DateOnly>();

        for (var i = 0; i < time.Length; i++)
        {
            if (time[i] is not { } date ||
                maxima[i] is not { } max ||
                codes[i] is not { } code)
            {
                throw new FormatException($"Forecast day {i} has a null value.");
            }

            if (!dates.Add(date))
            {
                throw new FormatException($"Forecast date {date:yyyy-MM-dd} repeats.");
            }

            forecasts.Add(new DailyForecast(date, max, code));
        }

        return new ForecastResult(utcOffsetSeconds, forecasts);
    }
}
