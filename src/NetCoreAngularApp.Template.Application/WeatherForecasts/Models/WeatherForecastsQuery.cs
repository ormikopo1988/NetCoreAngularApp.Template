using System.Globalization;
using System.Linq;
using System.Text;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Models;

public class WeatherForecastsQuery : BasePaginationQuery
{
    public string? Location { get; init; }

    public string? ValidateLocation() =>
        Location is not null && Normalize(Location).Length > WeatherForecast.LocationQueryMaxLength
            ? $"location must be at most {WeatherForecast.LocationQueryMaxLength} characters"
            : null;

    public string LocationKey(string defaultLocation)
    {
        var key = Normalize(Location ?? string.Empty);

        return key.Length > 0 ? key : Normalize(defaultLocation);
    }

    // NFC, drop UnicodeCategory.Format chars (zero-width etc.), trim, upper-case (CA1308)
    private static string Normalize(string value) =>
        new string(value.Normalize(NormalizationForm.FormC)
                .Where(c => char.GetUnicodeCategory(c) != UnicodeCategory.Format)
                .ToArray())
            .Trim()
            .ToUpperInvariant();
}
