using System;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;

public class WeatherForecastDto
{
    public Guid Id { get; set; }

    public DateOnly Date { get; set; }

    public int TemperatureC { get; set; }

    public int TemperatureF => 32 + (int)Math.Round(TemperatureC * 9 / 5.0);

    public string? Summary { get; set; }

    public string? Location { get; set; }
}
