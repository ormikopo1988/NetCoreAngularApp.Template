# Architecture

## Architectural Pattern: Clean Architecture

The codebase follows **Clean Architecture** (Onion Architecture) with strict dependency flow from outer layers inward. The Domain layer sits at the center with zero external project dependencies.

```
┌──────────────────────────────────────────────────────────┐
│  Presentation (Api)                                      │
│  ┌────────────────────────────────────────────────────┐  │
│  │  Infrastructure / Persistence                      │  │
│  │  ┌──────────────────────────────────────────────┐  │  │
│  │  │  Application                                 │  │  │
│  │  │  ┌────────────────────────────────────────┐  │  │  │
│  │  │  │  Domain (innermost, no dependencies)  │  │  │  │
│  │  │  └────────────────────────────────────────┘  │  │  │
│  │  └──────────────────────────────────────────────┘  │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

## Layer Responsibilities

### Domain (`NetCoreAngularApp.Template.Domain`)
- Entity definitions (`BaseEntity`, `BaseAuditableEntity`, `WeatherForecast`)
- Core types: `IResult<T>`, `Result<T>`, `Error`, `ErrorCode`
- Constants (`LogEventId`)
- No project references; depends only on `Microsoft.Extensions.Logging`

### Application (`NetCoreAngularApp.Template.Application`)
- Service interfaces and implementations (`IWeatherForecastService` / `WeatherForecastService`)
- DTOs (`WeatherForecastDto`)
- DTO mappers (extension methods)
- Pagination types (`PaginatedList<T>`, `BasePaginationQuery`)
- Depends on: **Domain**

### Persistence (`NetCoreAngularApp.Template.Persistence`)
- `ApplicationDbContext` (EF Core DbContext)
- `IApplicationDbContext` interface
- Entity configurations (Fluent API)
- Interceptors (`AuditableEntityInterceptor`)
- Database initialization and seeding (`ApplicationDbContextInitialiser`)
- Depends on: **Application**

### Infrastructure (`NetCoreAngularApp.Template.Infrastructure`)
- `IUser` / `CurrentUser` (identity abstraction)
- `TimeProvider.System` registration
- Depends on: **Application**

> Telemetry (Application Insights via OpenTelemetry / Azure Monitor) is wired in `ServiceDefaults`, not Infrastructure. Azure Key Vault configuration is wired in the Api project (`AddKeyVaultIfConfigured`).

### Api (`NetCoreAngularApp.Template.Api`)
- ASP.NET Core controllers (`WeatherForecastsController`)
- Global exception handler (`GlobalExceptionHandler`)
- Result-to-ActionResult extensions
- DI composition root (`Program.cs`)
- Depends on: **Infrastructure, Persistence, Migrations, ServiceDefaults, Client**

### Client (`NetCoreAngularApp.Template.Client`)
- Angular 19 SPA
- Builds to `wwwroot/` inside the Api project
- Communicates with backend via REST (`/api/*`)

### AppHost (`NetCoreAngularApp.Template.AppHost`)
- .NET Aspire orchestrator
- Provisions PostgreSQL and Application Insights for local dev
- Coordinates API and Client services

### ServiceDefaults (`NetCoreAngularApp.Template.ServiceDefaults`)
- Shared Aspire configuration (OpenTelemetry, health checks, service discovery, resilience)

## Design Patterns

### Result Pattern (Railway-Oriented Error Handling)
All service methods return `IResult<T>` instead of throwing exceptions. This provides explicit success/error paths:

```
IResult<T>
├── IsError: bool
├── Data: T?
└── Error: Error? (Code, Message, Exception)
```

Factory methods: `Results.Ok(value)`, `Results.NotFound(msg)`, `Results.InternalServerError(ex)`, etc.

`ResultExtensions.AsActionResult()` converts `IResult<T>` to the appropriate HTTP status code.

### DTO Mapping (Extension Methods)
Manual mapping via extension methods (e.g., `ToWeatherForecastDtos()`) rather than a mapping library like AutoMapper.

### EF Core Interceptor Pattern
`AuditableEntityInterceptor` hooks into `SaveChanges`/`SaveChangesAsync` to automatically populate `Created`, `CreatedBy`, `LastModified`, `LastModifiedBy` on entities that extend `BaseAuditableEntity`.

### Pagination
Standardized via `PaginatedList<T>` with `Items`, `Page`, `PageSize`, `Total`, and computed `HasNextPage`. `BasePaginationQuery.Validate()` enforces `Page >= 1` and `1 <= PageSize <= MaxPageSize` (100); list services return `Results.ValidationFailed` (400) when it fails.

### Layered Dependency Injection
Each layer exposes an `Add*()` extension method. The API's `Program.cs` chains them:

```csharp
builder.Services
    .AddPresentation(builder.Configuration)
    .AddApplication()
    .AddPersistence(builder.Configuration)
    .AddInfrastructure();
```

### Entity Configuration (Fluent API)
EF Core entity configurations are separated into `IEntityTypeConfiguration<T>` classes, auto-applied from the Persistence assembly.

## Data Flow

```
Angular HttpClient
    │ GET /api/weather-forecasts?Page=1&PageSize=10[&Location=Paris]
    ▼
WeatherForecastsController.GetAll()
    │ calls service with WeatherForecastsQuery
    ▼
WeatherForecastService.GetAllAsync()
    │ location key = normalized location (default "Athens")
    │ nothing stored for the key, or latest FetchedAt older than StaleAfterMinutes (60)?
    │   └─ refresh on read: IForecastProvider (OpenMeteoForecastProvider, typed HttpClient)
    │        geocoding-api.open-meteo.com  → top match (none → 404 if nothing stored)
    │        api.open-meteo.com/v1/forecast → 7 daily rows (max temp, WMO code)
    │      replace the key's rows, save once
    │      upstream failure → serve stored rows (stale), or 502 if nothing stored
    │ page query always reads the DB: key match, Date >= place-local today
    ▼
ApplicationDbContext (EF Core)
    │ Npgsql provider, snake_case naming
    ▼
PostgreSQL (weather_forecasts table)
    │ returns rows
    ▼
Entity → DTO mapping (ToWeatherForecastDtos)
    │ wrapped in PaginatedList<T>
    ▼
Results.Ok(paginatedList)
    │ IResult<T> → ActionResult<T>
    ▼
HTTP 200 JSON response
```

## Error Handling

1. **Service layer**: Catches exceptions, wraps in `Results.InternalServerError<T>(ex, eventId)`
2. **Controller layer**: `ResultExtensions.AsActionResult()` maps `ErrorCode` to HTTP status
3. **Global fallback**: `GlobalExceptionHandler` catches any unhandled exceptions and returns RFC 7807 Problem Details with a `traceId`

## Frontend-Backend Integration

- **Development**: Angular dev server (port 4200) proxies `/api/*` requests to .NET backend via `proxy.conf.js`
- **Production**: Angular builds to `wwwroot/` inside the API project. ASP.NET Core serves the SPA with `MapStaticAssets()` and `MapFallbackToFile("/index.html")`
- **Aspire**: AppHost orchestrates both services with automatic service discovery
