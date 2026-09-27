# Domain Model and Features

## Domain Entities

### Entity Hierarchy

```
BaseEntity (abstract)
├── Guid Id (auto-generated)
│
└── BaseAuditableEntity (abstract)
    ├── DateTimeOffset Created
    ├── string? CreatedBy
    ├── DateTimeOffset LastModified
    └── string? LastModifiedBy
```

### WeatherForecast

**Inherits from**: `BaseEntity`
**Location**: `src/NetCoreAngularApp.Template.Domain/Entities/WeatherForecast.cs`

| Property | Type | Persisted | Notes |
|----------|------|-----------|-------|
| Id | Guid | Yes | From BaseEntity, auto-generated |
| Date | DateOnly | Yes | Forecast date |
| TemperatureC | int | Yes | Temperature in Celsius |
| TemperatureF | int | No | Computed: `32 + (int)Math.Round(TemperatureC * 9 / 5.0)` |
| Summary | string? | Yes | Description (e.g., "Warm", "Cold") |

**EF Core Configuration** (`WeatherForecastConfiguration`): Ignores the computed `TemperatureF` property so it is not mapped to the database.

## API Endpoints

### Weather Forecasts

| Method | Route | Query Params | Response |
|--------|-------|-------------|----------|
| GET | `/api/weather-forecasts` | `page` (default 1, min 1), `pageSize` (default 10, 1-100) | `PaginatedList<WeatherForecastDto>` |

**Success Response (200):**
```json
{
  "items": [
    {
      "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
      "date": "2026-02-17",
      "temperatureC": 20,
      "temperatureF": 68,
      "summary": "Warm"
    }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 5,
  "hasNextPage": false
}
```

**Validation Error Response (400)** - `page` < 1 or `pageSize` outside 1-100: same Problem Details shape with `"title": "BadRequest"`, `"status": 400`, `"detail": "pageSize must be between 1 and 100"` (or `"page must be >= 1"`), `eventId` 11.

**Error Response (500, RFC 7807 Problem Details):**
```json
{
  "type": "https://datatracker.ietf.org/doc/html/rfc7231#section-6.6.1",
  "title": "InternalServerError",
  "status": 500,
  "detail": "Unhandled error",
  "extensions": {
    "eventId": 10,
    "traceId": "0HN1ABCDEF1G1K:00000001"
  }
}
```

### Health Endpoints

| Method | Route | Purpose |
|--------|-------|---------|
| GET | `/health` | Full health check (includes database) |
| GET | `/alive` | Liveness probe |

## Application Services

### IWeatherForecastService

**Location**: `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Interfaces/IWeatherForecastService.cs`

| Method | Parameters | Returns |
|--------|------------|---------|
| `GetAllAsync` | `BasePaginationQuery`, `CancellationToken` | `Task<IResult<PaginatedList<WeatherForecastDto>>>` |

**Implementation** (`WeatherForecastService`):
1. Counts total forecasts in the database
2. Applies pagination (Skip/Take)
3. Maps entities to DTOs via `ToWeatherForecastDtos()` extension
4. Wraps in `PaginatedList<T>` and returns `Results.Ok(...)`
5. On exception: logs with `LogEventId.WeatherForecastServiceGetAllFailed` (EventId 10) and returns `Results.InternalServerError<T>`

## Angular Frontend

### Components

**AppComponent** (`src/NetCoreAngularApp.Template.Client/src/app/app.component.ts`):
- Root application component
- Fetches weather forecasts on initialization via `HttpClient`
- Displays forecasts in an HTML table (Date, Temp C, Temp F, Summary)
- Shows loading indicator during fetch

### Bootstrap (standalone, no NgModules)

| File | Purpose |
|------|---------|
| `main.ts` | `bootstrapApplication(AppComponent, appConfig)` |
| `app/app.config.ts` | Root providers: `provideHttpClient`, `provideRouter` |
| `app/app.routes.ts` | Route table (currently empty) |

### TypeScript Interfaces

```typescript
interface WeatherForecast {
  date: string;
  temperatureC: number;
  temperatureF: number;
  summary: string;
}

interface PaginatedList<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  hasNextPage: boolean;
}
```

## Database

### Database: PostgreSQL 17

**Connection** (development): `Server=localhost;Port=5432;Database=NetCoreAngularAppTemplateDb;Username=postgres;Password=postgres`

**Naming Convention**: snake_case (table: `weather_forecasts`)

### Seed Data

`ApplicationDbContextInitialiser.SeedAsync()` inserts 5 weather forecasts on first run:

| Date | Temp (C) | Summary |
|------|----------|---------|
| Tomorrow + 1 | 20 | "Warm" |
| Tomorrow + 2 | 10 | "Cold" |
| Tomorrow + 3 | 0 | "Freezing" |
| Tomorrow + 4 | 30 | "Hot" |
| Tomorrow + 5 | 12 | "Cool" |

## Cross-Cutting Concerns

### Audit Trail
- `AuditableEntityInterceptor` (EF Core `SaveChangesInterceptor`)
- Automatically populates `Created`/`CreatedBy` on insert and `LastModified`/`LastModifiedBy` on update
- Reads current user from `IUser` and current time from `TimeProvider`
- Currently, `WeatherForecast` does not use `BaseAuditableEntity`, so auditing does not apply to it

### Global Exception Handling
- `GlobalExceptionHandler` implements `IExceptionHandler`
- Catches all unhandled exceptions
- Returns RFC 7807 Problem Details with `traceId` for correlation

### CORS
- Origins configured from `appsettings.json` `AllowCors` section
- Allows any header and credentials

### Identity
- Minimal abstraction: `IUser` interface with `Id` property
- `CurrentUser` implementation is a stub: a settable `Id` property that nothing populates yet (no `IHttpContextAccessor` wiring)
- No full authentication system is configured -- this is a placeholder for teams to add their own

## Background Jobs / Scheduled Tasks

None. The template does not include background processing. Database initialization and seeding happen at application startup.
