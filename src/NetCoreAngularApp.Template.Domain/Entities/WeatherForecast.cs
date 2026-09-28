using System;
using NetCoreAngularApp.Template.Domain.Common;

namespace NetCoreAngularApp.Template.Domain.Entities;

public class WeatherForecast : BaseEntity
{
    public DateOnly Date { get; set; }

    public int TemperatureC { get; set; }

    public int TemperatureF => 32 + (int)Math.Round(TemperatureC * 9 / 5.0);

    public string? Summary { get; set; }

    public const int LocationQueryMaxLength = 100;

    public string? Location { get; set; }

    public string? LocationQuery { get; set; }

    public DateTimeOffset? FetchedAt { get; set; }

    public int? UtcOffsetSeconds { get; set; }
}
