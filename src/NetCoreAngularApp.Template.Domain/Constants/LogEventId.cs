using Microsoft.Extensions.Logging;

namespace NetCoreAngularApp.Template.Domain.Constants;

public static class LogEventId
{
    #region WeatherForecastService

    public static readonly EventId WeatherForecastServiceGetAllFailed =
        new(10, nameof(WeatherForecastServiceGetAllFailed));

    public static readonly EventId WeatherForecastServiceGetAllInvalidQuery =
        new(11, nameof(WeatherForecastServiceGetAllInvalidQuery));

    public static readonly EventId WeatherForecastServiceLocationNotFound =
        new(12, nameof(WeatherForecastServiceLocationNotFound));

    public static readonly EventId WeatherForecastServiceRefreshFailed =
        new(13, nameof(WeatherForecastServiceRefreshFailed));

    public static readonly EventId WeatherForecastServiceProviderUnavailable =
        new(14, nameof(WeatherForecastServiceProviderUnavailable));

    public static readonly EventId WeatherForecastServiceConcurrentRefresh =
        new(15, nameof(WeatherForecastServiceConcurrentRefresh));

    #endregion
}
