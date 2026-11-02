# Architecture

The layer chain and the architecture registry: which exemplars are modern (mirror these) vs legacy (don't copy), so grounding and review measure against the right baseline. Human doc: `docs/architecture.md`.

- **Layer chain:** Controller (`Api/Controllers`) -> service interface (`Application/<Feature>/Interfaces`) -> `IApplicationDbContext` (`Application/Common/Interfaces`, EF `DbSet`, no repositories) -> `ApplicationDbContext` (Persistence). Services return `IResult<T>` via `Results.*` (`Domain/Common/Results.cs`), never throw for expected failures; controllers only call `.AsActionResult()`. External calls: Application interface, Infrastructure typed `HttpClient` (`IForecastProvider` -> `OpenMeteoForecastProvider`). Each layer registers via `DependencyInjection.Add*()`, chained in `Api/Program.cs`. Domain has zero project references and one package (`Microsoft.Extensions.Logging`) - keep it so.
- **Modern exemplars:** the WeatherForecasts slice - `WeatherForecastsController`, `WeatherForecastService`, `WeatherForecastsQuery`, `OpenMeteoForecastProvider`, `WeatherForecastConfiguration`; ADRs `docs/adr/0001`, `0002`.
- **Legacy (do not copy):** see anti-patterns.
- **Base types:** `BaseEntity` (Guid Id); `BaseAuditableEntity` (filled by `AuditableEntityInterceptor`); list queries extend `BasePaginationQuery`, return `PaginatedList<T>`.
- **Representative feature:** `GET /api/weather-forecasts`.

Doc drift (2026-11-02): `docs/architecture.md` puts `IApplicationDbContext` in Persistence (it is in Application); `docs/project-structure.md` says Angular 17, omits `Domain.Tests.Unit`.
