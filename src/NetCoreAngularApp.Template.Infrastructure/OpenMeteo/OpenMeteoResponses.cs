using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace NetCoreAngularApp.Template.Infrastructure.OpenMeteo;

internal sealed record GeocodingResponse(
    [property: JsonPropertyName("results")] IReadOnlyList<GeocodingResult>? Results);

internal sealed record GeocodingResult(
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("latitude")] double? Latitude,
    [property: JsonPropertyName("longitude")] double? Longitude);

internal sealed record ForecastResponse(
    [property: JsonPropertyName("utc_offset_seconds")] int? UtcOffsetSeconds,
    [property: JsonPropertyName("daily")] DailyResponse? Daily);

internal sealed record DailyResponse(
    [property: JsonPropertyName("time")] DateOnly?[]? Time,
    [property: JsonPropertyName("temperature_2m_max")] double?[]? TemperatureMax,
    [property: JsonPropertyName("weather_code")] int?[]? WeatherCode);
