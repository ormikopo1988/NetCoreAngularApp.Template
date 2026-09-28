using System;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;

public sealed record DailyForecast(DateOnly Date, double TemperatureMaxC, int WeatherCode);
