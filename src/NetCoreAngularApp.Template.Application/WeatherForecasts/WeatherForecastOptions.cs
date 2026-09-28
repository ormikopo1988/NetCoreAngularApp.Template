namespace NetCoreAngularApp.Template.Application.WeatherForecasts;

public class WeatherForecastOptions
{
    public const string SectionName = "WeatherForecasts";

    public const int ForecastDays = 7;

    public string DefaultLocation { get; init; } = "Athens";

    public int StaleAfterMinutes { get; init; } = 60;
}
