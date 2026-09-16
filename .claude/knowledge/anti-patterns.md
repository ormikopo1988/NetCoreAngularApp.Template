# Anti-pattern catalog

Patterns the review flags in new code. Decided with the owner 2026-09-16.

- FluentAssertions in new tests (`Directory.Packages.props`, 8.x) - Xceed commercial license - instead: AwesomeAssertions (drop-in fork); migrate existing tests opportunistically.

Deliberate house style, **not** anti-patterns (don't flag): service methods catching `Exception` into `Results.InternalServerError` (`WeatherForecastService.cs`); EF `DbSet` on `IApplicationDbContext` in Application; substituting `IApplicationDbContext` in unit tests for failure paths.
