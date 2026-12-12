using System;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;

public class WeatherForecastDto
{
    public Guid Id { get; set; }

    public DateOnly Date { get; set; }

    public int TemperatureC { get; set; }

    public int TemperatureF { get; set; }

    public string? Summary { get; set; }
}
