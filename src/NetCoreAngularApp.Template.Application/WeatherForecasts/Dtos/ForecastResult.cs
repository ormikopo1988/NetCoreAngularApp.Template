using System.Collections.Generic;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;

public sealed record ForecastResult(int UtcOffsetSeconds, IReadOnlyList<DailyForecast> Days);
