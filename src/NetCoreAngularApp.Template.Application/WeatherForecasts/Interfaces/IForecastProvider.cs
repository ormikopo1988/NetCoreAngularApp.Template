using System.Threading;
using System.Threading.Tasks;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;

// Failures throw; a place the geocoder does not know returns null.
public interface IForecastProvider
{
    Task<GeocodedPlace?> GeocodeAsync(
        string name,
        CancellationToken ct = default);

    Task<ForecastResult> GetDailyForecastAsync(
        double latitude,
        double longitude,
        int days,
        CancellationToken ct = default);
}
