# Architecture

Layer chain and architecture registry. Overview: `docs/architecture.md` (drift noted in README).

- **Layer chain:** Api controller -> `I<Feature>Service` (Application, returns `IResult<T>`) -> `IApplicationDbContext` (EF `DbSet`, deliberate) -> `ApplicationDbContext` (Persistence, internal). Domain references no project. Controllers return `.AsActionResult()` (`Api/Extensions/ResultExtensions.cs`). Each layer registers via its `DependencyInjection.cs` `Add*()`; `Api/Program.cs` chains them.
- **Rules:**
  - Domain references no project - Enforced by: review only
  - Application references only Domain - Enforced by: review only
  - `ApplicationDbContext` stays `internal` to Persistence (visible to Api, Migrations, Integration tests) - Enforced by: build (CS0122)
- **Modern exemplars:** WeatherForecasts slice - `Application/WeatherForecasts/{Dtos,Interfaces,Mappings,Services}`, `Api/Controllers/WeatherForecastsController.cs`, `Persistence/Configurations/WeatherForecastConfiguration.cs`. Manual DTO mapping via extension methods; one `LogEventId` per failure.
- **Legacy (do not copy):** none.
- **Base types:** `Domain/Common/BaseEntity.cs` (Guid Id), `Domain/Common/BaseAuditableEntity.cs` (audit fields set by `Persistence/Interceptors/AuditableEntityInterceptor.cs`); `BasePaginationQuery` / `PaginatedList<T>` for lists.
- **Representative feature:** WeatherForecasts (only slice), client `app.component.ts` to DB. A new API route also needs its path in client `src/proxy.conf.js` `context`, else `ng serve` can't reach it.
