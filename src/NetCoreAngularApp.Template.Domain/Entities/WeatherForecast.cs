using System;
using NetCoreAngularApp.Template.Domain.Common;

namespace NetCoreAngularApp.Template.Domain.Entities;

public class WeatherForecast : BaseEntity
{
    public DateOnly Date { get; set; }

    public int TemperatureC { get; set; }

    public int TemperatureF => (int)Math.Round(TemperatureC * 9.0 / 5.0 + 32, MidpointRounding.AwayFromZero);

    public string? Summary { get; set; }
}
