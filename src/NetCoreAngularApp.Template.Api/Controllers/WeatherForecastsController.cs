using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using NetCoreAngularApp.Template.Api.Extensions;
using NetCoreAngularApp.Template.Application.Common.Models;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Dtos;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Models;

namespace NetCoreAngularApp.Template.Api.Controllers;

[ApiController]
[Route("api/weather-forecasts")]
public class WeatherForecastsController : ControllerBase
{
    private readonly IWeatherForecastService _weatherForecastService;

    public WeatherForecastsController(IWeatherForecastService weatherForecastService)
    {
        _weatherForecastService = weatherForecastService;
    }

    [HttpGet]
    [ProducesResponseType<PaginatedList<WeatherForecastDto>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status500InternalServerError)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status502BadGateway)]
    public async Task<ActionResult<PaginatedList<WeatherForecastDto>>>
        GetAll([FromQuery] WeatherForecastsQuery request, CancellationToken ct)
    {
        return await _weatherForecastService
            .GetAllAsync(request, ct)
            .AsActionResult();
    }
}
