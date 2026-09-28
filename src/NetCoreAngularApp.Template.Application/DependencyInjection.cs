using System;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using NetCoreAngularApp.Template.Application.WeatherForecasts;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Interfaces;
using NetCoreAngularApp.Template.Application.WeatherForecasts.Services;
using NetCoreAngularApp.Template.Domain.Entities;

namespace NetCoreAngularApp.Template.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var weatherForecastOptions = configuration
            .GetSection(WeatherForecastOptions.SectionName)
            .Get<WeatherForecastOptions>() ?? new();

        if (string.IsNullOrWhiteSpace(weatherForecastOptions.DefaultLocation) ||
            weatherForecastOptions.DefaultLocation.Trim().Length > WeatherForecast.LocationQueryMaxLength)
        {
            throw new InvalidOperationException(
                $"{WeatherForecastOptions.SectionName}:DefaultLocation must be 1 to {WeatherForecast.LocationQueryMaxLength} characters.");
        }

        if (weatherForecastOptions.StaleAfterMinutes <= 0)
        {
            throw new InvalidOperationException(
                $"{WeatherForecastOptions.SectionName}:StaleAfterMinutes must be greater than 0.");
        }

        services.AddSingleton(weatherForecastOptions);

        services.AddScoped<IWeatherForecastService, WeatherForecastService>();

        return services;
    }
}
