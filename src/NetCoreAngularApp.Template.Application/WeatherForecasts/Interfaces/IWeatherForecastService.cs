using System.Threading;
using System.Threading.Tasks;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Models;
using NetCoreAngularApp.Template.Domain.Common;

namespace NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;

public interface IWeatherForecastService
{
    Task<IResult<PaginatedList<WeatherForecastDto>>>
        GetAllAsync(
            WeatherForecastsQuery queryOptions,
            CancellationToken ct = default);
}
