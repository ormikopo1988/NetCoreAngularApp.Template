# Real weather forecasts from Open-Meteo - Implementation Plan
**Goal:** `GET /api/weather-forecasts` serves real 7-day Open-Meteo forecasts for an optional `location`, stored in `weather_forecasts` and refreshed on read when older than 1h, with a stale fallback when upstream fails.  -  **Branch:** `feature/open-meteo-forecast-provider` off `feature/domain-tests-awesomeassertions` (a15b402)  -  **Tree:** C:/Users/ormik/source/repos/NetCoreAngularApp.Template (branch, per workflow-overrides.md Isolation: branch)  -  **Built by:** plan-to-code@3.1.0  -  **Model:** claude-opus-5-5  -  **Approved:** Orestis-Ierotheos Meikopoulos - 2026-09-27  -  **Proven:** a15b402 - 2026-09-28  -  **Updated:** 2026-09-28

## For Future Agents
- A task is ticked once, when its checks pass: its `Verify:` boxes flip in one edit, its `ran -> got` lines go to `BUILD.md`, its raw output to one file under `evidence/`; edit this file before deviating from it.
- Phase done -> `Status: Complete` here; the Verification Plan results and the Phase Summary in `BUILD.md`.
- All phases done -> Final Recap in `BUILD.md`, then the Deployment Plan where one exists.

## Settled Facts check (from ANALYSIS.md)
- [ ] SF1 Open-Meteo forecast + geocoding APIs - honoured: Task 2.2 `OpenMeteoForecastProvider`
- [ ] SF2 fetch-and-store, endpoint serves stored rows - honoured: Task 2.6. The refresh writes rows; the page query always reads the DB. Tests a and c read the DB back.
- [ ] SF3 optional `location` query param on the existing route, absent -> default - honoured: Task 2.3 `WeatherForecastsQuery.Location`, Task 2.7 controller binding, manual curl gate (F17)
- [ ] SF4 default Athens, configurable - honoured: Task 2.5 `WeatherForecastOptions.DefaultLocation = "Athens"`, section `WeatherForecasts`; binding is tested
- [ ] SF5 several geocoding matches -> top result - honoured: Task 2.2 `count=1`, first result taken (tested with a 2-result body)
- [ ] SF6 zero matches -> 404 - honoured: Task 2.6 when nothing is stored for the key (test f). With stored rows, no-match serves stale instead (F16, test m).
- [ ] SF7 refresh on read when older than 1h (configurable), no background job - honoured: Task 2.6. Stale means `latest FetchedAt < now - StaleAfterMinutes`; boundary tests s.
- [ ] SF8 upstream fails with stored rows -> 200 stale - honoured: Task 2.6; test d (theory over exception types and both calls)
- [ ] SF9 upstream fails with nothing stored -> 502 - honoured: Task 2.6, test e. Per the approved ANALYSIS Edge Cases, stored-but-all-past rows give an empty `200` (test l).
- [ ] SF10 7 forecast days - honoured: Task 2.6 passes `ForecastDays = 7`; test a asserts the provider args; Task 2.2 sends `forecast_days=7`
- [ ] SF11 today onward only - honoured: Task 2.6 filter `Date >= place-local today` (F10, test n)
- [ ] SF12 `temperatureC` = daily max, `temperatureF` derived - honoured: Task 2.2 reads `temperature_2m_max`; Task 2.6 rounds (F11, test c pins the midpoint and sign cases)
- [ ] SF13 `summary` = WMO code text - honoured: Task 2.1; test c asserts the stored Summary
- [ ] SF14 one new optional `location` response field only - honoured: Task 2.4. `utc_offset_seconds` is stored only, never mapped to the DTO.
- [ ] SF15 fake seed removed - honoured: Task 2.8. Existing local seed rows have a null key and are never returned; the migration does not delete them.
- [ ] SF16 client location column, still called without params - honoured: Task 3.1
- [ ] SF17 non-commercial, no key, no secret - honoured: Task 2.2 fixed URLs, no key parameter
- [ ] SF18 pagination contract unchanged - honoured: `BasePaginationQuery` is not edited; `WeatherForecastsQuery` derives from it

## Fork Decisions
| # | Fork | Decision | Precedent (`file:line`) | Decided by | ADR |
|---|------|----------|------------------------|------------|-----|
| F1 | Data source / storage / freshness | Fetch-and-store, refresh on read after 1h, stale fallback | - | user 2026-09-27 (ANALYSIS SF2, SF7, SF8) | `docs/adr/0001-open-meteo-fetch-and-store.md` |
| F2 | Stored-place key | `location_query` = input NFC-normalized, format (Cf, e.g. zero-width) characters removed, trimmed, **upper-cased** (CA1308 forbids `ToLowerInvariant` under `AnalysisMode All`). Lookup needs no outbound call. | - | user 2026-09-27; upper-case per review 2026-09-28 | `docs/adr/0002-forecast-place-key.md` |
| F3 | Concurrent refresh | Unique `(location_query, date)`. A refresh loads that key's tracked rows **before** calling the provider, then removes them, adds fresh ones, and saves once. Catches **only** a `DbUpdateException` whose inner `DbException.SqlState == "23505"`, or a `DbUpdateConcurrencyException`: log id 15 and serve what's stored. Any other `DbUpdateException` -> 500. | - | user 2026-09-27; narrowed per review 2026-09-28 | in 0002 |
| F4 | `location` input rules | Blank -> default; normalized length > 100 -> 400 `location must be at most 100 characters` | `Application/Common/Models/BasePaginationQuery.cs:11-24` | user 2026-09-27 | none - not lasting |
| F5 | Base branch | Current branch a15b402; `main` lacks the cited code | `git log main..HEAD` | user 2026-09-27 | none - not lasting |
| F6 | Outbound abstraction placement | Interface in Application, implementation in Infrastructure | `Application/Common/Interfaces/IUser.cs:3-6` -> `Infrastructure/Identity/CurrentUser.cs:5-8` | precedent | none |
| F7 | Http stack for Infrastructure without a new package | `<FrameworkReference Include="Microsoft.AspNetCore.App" />` + typed `AddHttpClient` | `Persistence/NetCoreAngularApp.Template.Persistence.csproj:8` | precedent | none |
| F8 | Config binding | `AddApplication(IServiceCollection, IConfiguration)`; `GetSection(...).Get<T>() ?? new()`; invalid values -> `InvalidOperationException` at startup; registered as a singleton | signature `Persistence/DependencyInjection.cs:13-15`; binding `Api/DependencyInjection.cs:16-17`; singleton registration has no precedent (planner) | precedent + planner | none |
| F9 | Clock | Inject `TimeProvider`; tests use a settable fake | `Persistence/Interceptors/AuditableEntityInterceptor.cs:16-24`, `Infrastructure/DependencyInjection.cs:14` | precedent | none |
| F10 | "Today" | **Place-local**: store `utc_offset_seconds` from the forecast response; `today = DateOnly.FromDateTime(now.UtcDateTime.AddSeconds(offset))` | - | user 2026-09-28 | in 0001 (addendum) |
| F11 | Rounding of max temperature | `(int)Math.Round(value)` (to-even midpoint) | `Domain/Entities/WeatherForecast.cs:12` | precedent | none |
| F12 | Upstream URLs | Hard-coded constants in Infrastructure, not configurable | - (threat-surface.md URL/SSRF) | planner - flagged at GATE, approved | none |
| F13 | Unknown WMO code | `summary = null` | `WeatherForecastDto.cs:15` (nullable) | planner - flagged at GATE, approved | none |
| F14 | 502 result construction | `Results.Error<T>(Results.BadGateway(msg, eventId))`; no Domain change | `Domain/Common/Results.cs:126-134,157-166` | precedent (existing API) | none |
| F15 | Integration-test doubles | Hand-written `FakeForecastProvider` + `SettableTimeProvider` (test project), swapped in by the assembly fixture. No new packages. | `NetCoreAngularAppTemplateFixture.cs:52` (`RemoveAll<IHostedService>` swap) | precedent | none |
| F16 | Geocode no-match while rows are stored | Treated as a failed refresh -> 200 stale; 404 only when nothing is stored | - | user 2026-09-28 | in 0001 (addendum) |
| F17 | `location` binding gate | Manual curl in the Phase 2 Verification Plan, recorded in `BUILD.md`; no HTTP test tier added | verification-tooling.md "no HTTP" | user 2026-09-28 | none |

## Proven at planning
Raw output: `evidence/planning.txt` (drafting), `evidence/prove.txt` (PROVE, 2026-09-27/28).

Upstream API shapes:
- ran geocoding `name=Athens&count=1` -> got `200 {"results":[{"name":"Athens","latitude":37.98376,"longitude":23.72784,...}]}`
- `name=athens` and `name=ATHENS` -> got the same top result; case doesn't matter
- `name=athens%E2%80%8B` (zero-width suffix) -> also Athens. Normalization strips Cf characters so this doesn't store a duplicate key.
- `name=zzqxqzzq` and `name=A` -> got `200 {"generationtime_ms":...}`, **no `results` key** (the docs claim `[]`, which is wrong)
- ran forecast Athens `daily=temperature_2m_max,weather_code&timezone=auto&forecast_days=7` -> got `200`, `utc_offset_seconds:10800`, `daily.time` 7 × `yyyy-MM-dd`, maxima doubles (`21.3`), codes ints
- ran forecast New York -> got `utc_offset_seconds:-14400`. West-of-UTC offsets are real, which is why F10 is place-local.
- ran forecast `latitude=999` -> got `400 {"reason":"Latitude must be in range ...","error":true}`

Tooling and build facts:
- ran `dotnet ef --version` -> got `10.0.5`; `docker info` -> got `29.8.0`; `git branch -a | grep -c open-meteo-forecast-provider` -> got `0`
- **green with negative control (F7):** scratch net10 classlib with `AddHttpClient<IP,Pv>()` + `GetFromJsonAsync`:
  - without FrameworkReference -> got `error CS1061: 'IServiceCollection' does not contain a definition for 'AddHttpClient'`
  - with it -> got `Build succeeded. 0 Error(s)`
- **green:** `microsoft.extensions.hosting.nuspec` 10.0.12 depends on `Microsoft.Extensions.Configuration.Binder 10.0.12` (compile asset), so `Get<T>()` resolves in Application
- **green:** `dotnet ef migrations has-pending-model-changes` -> got `No changes have been made to the model since the last migration.`
- **green:** `singleTest` Domain `*WeatherForecastTests` -> got `total: 5 failed: 0`; negative control `*NoSuchClassXyz` -> got `exit code: 8`
- **green:** `clientSingleTest src/app/app.component.spec.ts` -> got `TOTAL: 2 SUCCESS`. Karma colours `Executed n of n SUCCESS`, so checks match `TOTAL: <n> SUCCESS` only.
- **green (docs):** `AddStandardResilienceHandler` defaults (learn.microsoft.com, 2026-03-30): total 30s, 3 retries (exponential, jitter, 2s), attempt 10s. It retries 5xx/408/429/`HttpRequestException`, not 400.
  - **Consequence:** a refresh can take up to ~60s (geocode + forecast) before the fallback or the 502. Accepted.
- **green with negative control (analyzers):** scratch build with the repo analyzer settings: `ToLowerInvariant` -> got `error CA1308`; `ToUpperInvariant` -> no CA1308, no CS errors (proves `NormalizationForm`, `UnicodeCategory.Format`, `DbException.SqlState` resolve). CA1062 is suppressed in the repo (`.editorconfig:264-265`).
  - `.editorconfig` suppresses CA1062 (`:264-265`) but not CA1308, and `Directory.Build.props:6-8` treats warnings as errors -> key upper-cased (F2)
  - Sonar S1075 (hard-coded URI) and CA2000 in tests are `unproven - PROVE`: the per-task build after 2.2 decides. If they fire, use a `[SuppressMessage]` with justification, or `using` in tests.
- **refuted, then corrected:** "no prod migration step". `azure-dev.yml:137-144` runs the EF bundle then `azd deploy` in one run (see Deployment Plan).

Pending until implementation:
- EF deletes-before-inserts on the shared unique index (test c)
- a unique violation surfaces as `DbUpdateException` with inner `DbException.SqlState == "23505"` (`UNVERIFIED` - Npgsql `PostgresException` overrides `SqlState`; test i proves it, and its negative control is to drop `.IsUnique()`, so test i must go red)
- the migration down path (Step 1.2.3)

## Threat surface
New trust boundaries: the caller-controlled `location` input, and the first outbound HTTP call.
| Threat | Finding | Handled where |
|---|---|---|
| Spoofing | Upstream identity | HTTPS to fixed hosts (F12); default certificate validation |
| Tampering | `location` injected into the upstream query string | `Uri.EscapeDataString` (test 2.2 #3); EF parameters only |
| Repudiation | Refresh failures untraceable | LogEventIds 12-15 with `{LocationQuery}`; `traceId` in ProblemDetails (`ResultExtensions.cs:27-31`) |
| Information disclosure | Upstream error text echoed | The 502 detail is fixed `"Weather provider unavailable"`; the upstream `reason` is logged only |
| Denial of service | Unauthenticated callers vary `location` to force 2 outbound calls and a DB write each | 100-char cap (F4), Cf-strip normalization (F2), 1h reuse per key. **Residual:** no rate limit/auth; row growth by distinct keys. Out of Scope. |
| Elevation of privilege | - | n/a: no auth, no user data |

## Observability
- **Logs:** `ILogger` templates with new `LogEventId`s:
  - 12 `WeatherForecastServiceLocationNotFound` (Information)
  - 13 `WeatherForecastServiceRefreshFailed` (Warning, "serving stale")
  - 14 `WeatherForecastServiceProviderUnavailable` (Error, 502)
  - 15 `WeatherForecastServiceConcurrentRefresh` (Information)
- **Traces and metrics:** HttpClient spans and metrics come free from `ServiceDefaults/Extensions.cs:67,74` (Api host only).

## Phase 1: Schema expand - forecast place columns
Status: Complete
_Slice: the new nullable columns and unique index deploy alone. Old code neither reads nor writes them. Playbook: the schema step and the code that requires it never share a deploy._   -   _Concern gates: Schema change - migration in `src/NetCoreAngularApp.Template.Migrations`, down path run, Integration tier green (the fixture applies migrations, `NetCoreAngularAppTemplateFixture.cs:26-29`)._

### Task 1.1: Place columns on the entity
**Files:** `src/NetCoreAngularApp.Template.Domain/Entities/WeatherForecast.cs`, `src/NetCoreAngularApp.Template.Persistence/Configurations/WeatherForecastConfiguration.cs`  -  **Blocked by:** none  -  **Why:** stored rows carry place, lookup key, fetch time and UTC offset (SF2, SF7, F2, F10)
- Step 1.1.1 - The entity gains, after `Summary` (`WeatherForecast.cs:14`). All are nullable because this is the expand step:

```csharp
public const int LocationQueryMaxLength = 100;

public string? Location { get; set; }

public string? LocationQuery { get; set; }

public DateTimeOffset? FetchedAt { get; set; }

public int? UtcOffsetSeconds { get; set; }
```

- Step 1.1.2 - The configuration adds, after the `Ignore` (`WeatherForecastConfiguration.cs:12-13`):

```csharp
builder
    .Property(wf => wf.LocationQuery)
    .HasMaxLength(WeatherForecast.LocationQueryMaxLength);

builder
    .HasIndex(wf => new { wf.LocationQuery, wf.Date })
    .IsUnique();
```

- [x] Step 1.1.3 - Verify: run `dotnet build NetCoreAngularApp.Template.sln` -> expect `0 Warning(s)` and `0 Error(s)` (amended at build 2026-09-28: `0 Error(s)` and no warning beyond baseline `ASPIRE010` from AppHost targets - pre-existing at a15b402, applies to every `0 Warning(s)` below); run `dotnet test --project tests/NetCoreAngularApp.Template.Domain.Tests.Unit` -> expect `failed: 0`

### Task 1.2: Migration `AddForecastLocation`
**Files:** `src/NetCoreAngularApp.Template.Migrations/Migrations/<timestamp>_AddForecastLocation{,.Designer}.cs`, `ApplicationDbContextModelSnapshot.cs`  -  **Blocked by:** previous  -  **Why:** the schema-change concern gate; expand only
- Step 1.2.1 - run `dotnet ef migrations add "AddForecastLocation" --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api` (README.md:61).
  - `Up`: `location text NULL`, `location_query varchar(100) NULL`, `fetched_at timestamptz NULL`, `utc_offset_seconds integer NULL`, unique index `ix_weather_forecasts_location_query_date`.
  - `Down`: drops them.
  - (added at build 2026-09-28) The scaffolded `CreateIndex(columns: new[] {...})` trips `CA1861` (warnings are errors). Add `CA1861` to `<NoWarn>` in `src/NetCoreAngularApp.Template.Migrations/NetCoreAngularApp.Template.Migrations.csproj:4`, beside the existing generator suppressions `IDE0161;IDE0053;S1186`; the generated file stays untouched.
- [x] Step 1.2.2 - Verify:
  - run `dotnet ef migrations has-pending-model-changes --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api` -> expect `No changes have been made to the model since the last migration.`
  - run `grep -cE "Sql\(|InsertData|UpdateData|DeleteData" src/NetCoreAngularApp.Template.Migrations/Migrations/*_AddForecastLocation.cs` -> expect `0`
- [x] Step 1.2.3 - Verify the down path on a **throwaway** DB on port 55432. This never touches the dev DB on 5432. Let `CS = "Host=localhost;Port=55432;Database=om_plan;Username=postgres;Password=postgres"` and `EF = --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api --connection "$CS"`.
  1. run `docker run --name om-plan-pg -p 55432:5432 -e POSTGRES_PASSWORD=postgres -d postgres:17`
  2. run `dotnet ef database update $EF` -> expect `Done.`
  3. run `docker exec om-plan-pg psql -U postgres -d om_plan -c "\d weather_forecasts"` -> expect `location_query | character varying(100)`, `utc_offset_seconds | integer` and `"ix_weather_forecasts_location_query_date" UNIQUE, btree (location_query, date)`
  4. run `dotnet ef database update 20250228133010_InitialMigration $EF` -> expect `Done.`, and the same `\d` -> expect none of those columns and no such index
  5. run `dotnet ef database update $EF` -> expect `Done.`
  6. run `docker rm -f om-plan-pg`
- [x] Step 1.2.4 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration --filter-class "*WeatherForecastServiceTests"` -> expect `failed: 0`, `total: 2` (the existing tests; the columns are nullable and unused)

### Verification Plan
- run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` -> expect `failed: 0` (Docker running; this is a deploy checkpoint)
- run `dotnet test --project tests/NetCoreAngularApp.Template.Domain.Tests.Unit` -> expect `failed: 0`
- Adversarial probe:
  - Malformed: n/a - no parser
  - Duplicated: tested - unique index present per Step 1.2.3 `\d`; behaviour tested by 2.6 test i
  - Mis-cased: n/a - no input path
  - Invisible characters: n/a - no input path
  - Quoted/escaped: n/a - no input path
  - Boundary magnitude: n/a - length enforced at input (2.3)
  - Wrong arity: n/a - no input path
  - Reserved labels: n/a - no output vocabulary

## Phase 2: Live forecasts through the endpoint
Status: Complete
_Slice: `GET /api/weather-forecasts[?location=]` geocodes, fetches, stores and serves real forecasts, end to end from the controller to Postgres and Open-Meteo, demoable with curl. The provider (2.2) is folded in because it can't be demoed alone._   -   _Concern gates: Security/auth - the threat surface above is walked in review; no auth ADR is owed (no user data)._

### Task 2.1: WMO weather-code descriptions
**Files:** `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Mappings/WeatherCodeDescriptions.cs` (new), `tests/NetCoreAngularApp.Template.Application.Tests.Unit/WeatherForecasts/Mappings/WeatherCodeDescriptionsTests.cs` (new)  -  **Blocked by:** Phase 1  -  **Why:** SF13; this mapping table is the decision
- Step 2.1.1 - `public static class WeatherCodeDescriptions` mirrors the static mapping class `WeatherForecastExtensions.cs:9`. Unknown codes return `null` (F13).

```csharp
public static string? Describe(int code) => code switch
{
    0 => "Clear sky", 1 => "Mainly clear", 2 => "Partly cloudy", 3 => "Overcast",
    45 => "Fog", 48 => "Depositing rime fog",
    51 => "Light drizzle", 53 => "Moderate drizzle", 55 => "Dense drizzle",
    56 => "Light freezing drizzle", 57 => "Dense freezing drizzle",
    61 => "Slight rain", 63 => "Moderate rain", 65 => "Heavy rain",
    66 => "Light freezing rain", 67 => "Heavy freezing rain",
    71 => "Slight snowfall", 73 => "Moderate snowfall", 75 => "Heavy snowfall", 77 => "Snow grains",
    80 => "Slight rain showers", 81 => "Moderate rain showers", 82 => "Violent rain showers",
    85 => "Slight snow showers", 86 => "Heavy snow showers",
    95 => "Thunderstorm", 96 => "Thunderstorm with slight hail", 99 => "Thunderstorm with heavy hail",
    _ => null
};
```

- Step 2.1.2 - Tests (AwesomeAssertions, mirroring `BasePaginationQueryTests.cs:1-24`). Expected strings are literals from the Open-Meteo docs table.
  - `Describe_ShouldReturnText_WhenCodeIsKnown`: Theory `(0,"Clear sky")`, `(3,"Overcast")`, `(45,"Fog")`, `(61,"Slight rain")`, `(95,"Thunderstorm")`, `(99,"Thunderstorm with heavy hail")`
  - `Describe_ShouldReturnNull_WhenCodeIsUnknown`: Theory `4`, `-1`, `100`
- [x] Step 2.1.3 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Unit --filter-class "*WeatherCodeDescriptionsTests"` -> expect `failed: 0`, `total: 9`

### Task 2.2: Open-Meteo forecast provider
**Files:**
- new: `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Interfaces/IForecastProvider.cs`, `.../Dtos/GeocodedPlace.cs`, `.../Dtos/DailyForecast.cs`, `.../Dtos/ForecastResult.cs`, `src/NetCoreAngularApp.Template.Infrastructure/OpenMeteo/OpenMeteoForecastProvider.cs`, `.../OpenMeteo/OpenMeteoResponses.cs`
- edited: `src/NetCoreAngularApp.Template.Infrastructure/NetCoreAngularApp.Template.Infrastructure.csproj`, `src/NetCoreAngularApp.Template.Infrastructure/DependencyInjection.cs`, `tests/NetCoreAngularApp.Template.Application.Tests.Integration/NetCoreAngularApp.Template.Application.Tests.Integration.csproj` (add `<PackageReference Include="AwesomeAssertions" />`; the version is already in `Directory.Packages.props`)
- tests (new): `tests/NetCoreAngularApp.Template.Application.Tests.Integration/Infrastructure/OpenMeteo/OpenMeteoForecastProviderTests.cs`, `.../StubHttpMessageHandler.cs`

**Blocked by:** previous  -  **Why:** SF1, SF5, SF10, SF12, SF17, F10

- Step 2.2.1 - Contract (F6), mirroring `IWeatherForecastService.cs:9-15`. Failures throw; not-found returns `null`.

```csharp
public interface IForecastProvider
{
    Task<GeocodedPlace?> GeocodeAsync(string name, CancellationToken ct = default);

    Task<ForecastResult> GetDailyForecastAsync(
        double latitude, double longitude, int days, CancellationToken ct = default);
}

public sealed record GeocodedPlace(string Name, double Latitude, double Longitude);

public sealed record DailyForecast(DateOnly Date, double TemperatureMaxC, int WeatherCode);

public sealed record ForecastResult(int UtcOffsetSeconds, IReadOnlyList<DailyForecast> Days);
```

- Step 2.2.2 - The Infrastructure csproj gets `<FrameworkReference Include="Microsoft.AspNetCore.App" />` (F7, `Persistence.csproj:8`). (added at build 2026-09-28) Its `Microsoft.Extensions.DependencyInjection.Abstractions` PackageReference is removed: the framework supplies it, and keeping it fails the build with `NU1510` (warnings are errors). `Persistence.csproj` has the same shape.
- Step 2.2.3 - `public class OpenMeteoForecastProvider(HttpClient httpClient) : IForecastProvider` (public like `CurrentUser.cs:5`). Constants (F12):
  - `GeocodingUrl = "https://geocoding-api.open-meteo.com/v1/search"`
  - `ForecastUrl = "https://api.open-meteo.com/v1/forecast"`

  Requests:
  - Geocode: `?name={Uri.EscapeDataString(name)}&count=1&language=en&format=json`. It takes `results[0]`; an absent or empty `results` returns `null`.
  - Forecast: `?latitude={lat.ToString(CultureInfo.InvariantCulture)}&longitude={...invariant}&daily=temperature_2m_max,weather_code&timezone=auto&forecast_days={days}`

  Handling:
  - A non-success status -> `EnsureSuccessStatusCode()` throws.
  - `FormatException` when: `daily` or `utc_offset_seconds` is missing; the three arrays differ in length; any element is null; or a date repeats.
  - `OpenMeteoResponses.cs` holds internal records with `[JsonPropertyName]` (`double?[]`, `int?[]`, `int? utc_offset_seconds`).
- Step 2.2.4 - `Infrastructure/DependencyInjection.cs`, before `return services;` (`:16`): `services.AddHttpClient<IForecastProvider, OpenMeteoForecastProvider>();`
- Step 2.2.5 - Tests (AwesomeAssertions): `using var client = new HttpClient(new StubHttpMessageHandler(status, json))`; the stub records `RequestUri`. The bodies are the shapes in `evidence/planning.txt` with synthetic values.
  1. `GeocodeAsync_ShouldReturnFirstResult_WhenSeveralPresent` -> body with Athens then "Athens, Georgia"; expect `new GeocodedPlace("Athens", 37.98376, 23.72784)`; the query contains `count=1`
  2. `GeocodeAsync_ShouldReturnNull_WhenResultsKeyAbsent` -> `{"generationtime_ms":0.5}` -> `null`
  3. `GeocodeAsync_ShouldEscapeName_WhenNameHasQueryCharacters` -> `"PARIS&count=100"` -> the query contains `name=PARIS%26count%3D100` and exactly one `count=`
  4. `GetDailyForecastAsync_ShouldMapAllDays_WhenResponseValid` -> the **full** expected list of 7 `(date, max, code)` tuples and `UtcOffsetSeconds 10800`; the query contains `forecast_days=7`, `daily=temperature_2m_max,weather_code`, `timezone=auto`
  5. `GetDailyForecastAsync_ShouldThrow_WhenArraysDifferInLength` -> `FormatException`
  6. `GetDailyForecastAsync_ShouldThrow_WhenTemperatureIsNull` -> `FormatException`
  7. `GetDailyForecastAsync_ShouldThrow_WhenWeatherCodeIsNull` -> `FormatException`
  8. `GetDailyForecastAsync_ShouldThrow_WhenDateRepeats` -> `FormatException`
  9. `GetDailyForecastAsync_ShouldThrow_WhenDailyMissing` -> body `{}` -> `FormatException` (not `NullReferenceException`)
  10. `GetDailyForecastAsync_ShouldThrow_WhenStatusIsBadRequest` -> 400 body -> `HttpRequestException`
  11. `GetDailyForecastAsync_ShouldFormatCoordinatesInvariantly_WhenCultureUsesComma` -> set `CultureInfo.CurrentCulture = new("el-GR")` (restore in `finally`); the query contains `latitude=37.98376` and not `37,98376`
- [x] Step 2.2.6 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration --filter-class "*OpenMeteoForecastProviderTests"` -> expect `failed: 0`, `total: 11`; run `dotnet build NetCoreAngularApp.Template.sln` -> expect `0 Warning(s)`, `0 Error(s)` (this decides S1075/CA2000)

### Task 2.3: `location` query model
**Files:** `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Models/WeatherForecastsQuery.cs` (new), `tests/NetCoreAngularApp.Template.Application.Tests.Unit/WeatherForecasts/Models/WeatherForecastsQueryTests.cs` (new)  -  **Blocked by:** Phase 1  -  **Why:** SF3, F2, F4
- Step 2.3.1 - `public class WeatherForecastsQuery : BasePaginationQuery` (mirrors `Common/Models/BasePaginationQuery.cs`; the base is untouched, SF18):

```csharp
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
```

- Step 2.3.2 - Tests (AwesomeAssertions). Long strings are built in the body with `new string('a', n)`.
  - `ValidateLocation_ShouldReturnNull_WhenLengthWithinLimit`: Theory `null`, `""`, 100 chars, `" " + 100 chars + " "`
  - `ValidateLocation_ShouldReturnError_WhenNormalizedLengthExceedsLimit`: 101 chars -> `"location must be at most 100 characters"`
  - `LocationKey_ShouldUseDefault_WhenLocationBlank`: Theory `null`, `""`, `"  ​ "` -> `"ATHENS"` for default `"Athens"`
  - `LocationKey_ShouldNormalize_WhenInputVaries`: Theory with the expected value as a literal:
    - `("athens","ATHENS")`
    - `(" Athens ","ATHENS")`
    - `("athens\t","ATHENS")`
    - `("athens​","ATHENS")`
    - `("Athéns","ATHÉNS")` (NFD -> NFC)
- [x] Step 2.3.3 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Unit --filter-class "*WeatherForecastsQueryTests"` -> expect `failed: 0`, `total: 13`; run `dotnet build NetCoreAngularApp.Template.sln` -> expect `0 Warning(s)`, `0 Error(s)`

### Task 2.4: `location` on the response row
**Files:** `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Dtos/WeatherForecastDto.cs`, `.../Mappings/WeatherForecastExtensions.cs`, `tests/NetCoreAngularApp.Template.Application.Tests.Unit/WeatherForecasts/Mappings/WeatherForecastExtensionsTests.cs`  -  **Blocked by:** Phase 1  -  **Why:** SF14
- Step 2.4.1 - Add `public string? Location { get; set; }` after `Summary` (`WeatherForecastDto.cs:15`). No offset field.
- Step 2.4.2 - Add `Location = wf.Location` in `WeatherForecastExtensions.cs:23-29`.
- Step 2.4.3 - In `WeatherForecastExtensionsTests.cs:15-40`, set `Location = "Athens"` and `Summary = "Sunny"` on the entity; assert `dto.Location.Should().Be("Athens")`. The distinct values catch a swapped binding. The file stays on FluentAssertions.
- [x] Step 2.4.4 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Unit --filter-class "*WeatherForecastExtensionsTests"` -> expect `failed: 0`, `total: 4`

### Task 2.5: Options and wiring
**Files:** `src/NetCoreAngularApp.Template.Application/WeatherForecasts/WeatherForecastOptions.cs` (new), `src/NetCoreAngularApp.Template.Application/DependencyInjection.cs`, `src/NetCoreAngularApp.Template.Api/Program.cs`, `src/NetCoreAngularApp.Template.Api/appsettings.json`, `tests/NetCoreAngularApp.Template.Application.Tests.Integration/NetCoreAngularAppTemplateFixture.cs`, `tests/NetCoreAngularApp.Template.Application.Tests.Unit/DependencyInjectionTests.cs` (new)  -  **Blocked by:** 2.2  -  **Why:** SF4, SF7 "configurable"; F8
- Step 2.5.1 - `WeatherForecastOptions`: `public const string SectionName = "WeatherForecasts"`, `public string DefaultLocation { get; init; } = "Athens"`, `public int StaleAfterMinutes { get; init; } = 60`, `public const int ForecastDays = 7`.
- Step 2.5.2 - `AddApplication(this IServiceCollection services, IConfiguration configuration)`:
  - bind `GetSection(SectionName).Get<WeatherForecastOptions>() ?? new()`
  - throw `InvalidOperationException` when `DefaultLocation` is blank, when its trimmed length is > `WeatherForecast.LocationQueryMaxLength`, or when `StaleAfterMinutes <= 0`
  - `services.AddSingleton(options)`

  Callers: `Program.cs:16` and `NetCoreAngularAppTemplateFixture.cs:48` pass their configuration. `Api/appsettings.json` gets `"WeatherForecasts": { "DefaultLocation": "Athens", "StaleAfterMinutes": 60 }`.
- Step 2.5.3 - The fixture (F15), after `AddInfrastructure()` (`:49`), mirroring `:52`: `RemoveAll<IForecastProvider>()` + `AddSingleton<FakeForecastProvider>()` + `AddSingleton<IForecastProvider>(sp => sp.GetRequiredService<FakeForecastProvider>())`; `RemoveAll<TimeProvider>()` + a singleton `SettableTimeProvider`. Both classes are new in the test project. The fake records its arguments (`GeocodeNames`, `ForecastArgs`) and call counts. Its default Funcs throw `InvalidOperationException("FakeForecastProvider not configured")`.
- Step 2.5.4 - Tests (AwesomeAssertions), `DependencyInjectionTests`:
  - `AddApplication_ShouldBindOptions_WhenSectionPresent` -> in-memory `WeatherForecasts:DefaultLocation=Paris`, `StaleAfterMinutes=5` -> the resolved options are `Paris`, `5`
  - `AddApplication_ShouldUseDefaults_WhenSectionAbsent` -> `Athens`, `60`
  - `AddApplication_ShouldThrow_WhenOptionsInvalid`: Theory (`""`, 60), (101 chars, 60), (`"Athens"`, 0)
- [x] Step 2.5.5 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Unit --filter-class "*DependencyInjectionTests"` -> expect `failed: 0`, `total: 5`; run `dotnet build NetCoreAngularApp.Template.sln` -> expect `0 Error(s)`. Build only: the service signature lands in 2.6, so the Integration run waits for 2.6.

### Task 2.6: Refresh-on-read service
**Files:** `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Services/WeatherForecastService.cs`, `.../Interfaces/IWeatherForecastService.cs`, `src/NetCoreAngularApp.Template.Domain/Constants/LogEventId.cs`, `tests/NetCoreAngularApp.Template.Application.Tests.Unit/WeatherForecasts/Services/WeatherForecastServiceTests.cs`, `.../WeatherForecastServiceValidationTests.cs`, `tests/NetCoreAngularApp.Template.Application.Tests.Integration/WeatherForecasts/Services/WeatherForecastServiceTests.cs`  -  **Blocked by:** 2.1, 2.3, 2.4, 2.5  -  **Why:** SF2, SF6-SF11, F1-F3, F10, F16
- Step 2.6.1 - `IWeatherForecastService.GetAllAsync(WeatherForecastsQuery queryOptions, CancellationToken ct = default)` (`:11-14`). `LogEventId.cs:13` gets ids 12-15, same `new(n, nameof(...))` shape.
- Step 2.6.2 - The constructor takes `ILogger<WeatherForecastService>`, `IApplicationDbContext`, `IForecastProvider`, `WeatherForecastOptions`, `TimeProvider`. The order of checks is the decision:

```csharp
// 1. pagination (unchanged) -> 400 id 11; 2. ValidateLocation -> 400 id 11
var key = queryOptions.LocationKey(_options.DefaultLocation);
var now = _timeProvider.GetUtcNow();
try
{
    var latest = await _db.WeatherForecasts.AsNoTracking()
        .Where(wf => wf.LocationQuery == key)
        .OrderByDescending(wf => wf.FetchedAt)
        .Select(wf => new { wf.FetchedAt, wf.UtcOffsetSeconds })
        .FirstOrDefaultAsync(ct);                                          // null when nothing stored
    var stored = latest is not null;
    if (!stored || latest!.FetchedAt < now.AddMinutes(-_options.StaleAfterMinutes))   // strict <: exactly 60 min is fresh
    {
        var outcome = await TryRefreshAsync(key, now, ct);
        if (outcome == RefreshOutcome.NotFound && !stored)                  // F16: no-match with rows -> stale
            return Results.NotFound<PaginatedList<WeatherForecastDto>>(
                $"location '{key}' not found", LogEventId.WeatherForecastServiceLocationNotFound);
        if (outcome == RefreshOutcome.Failed && !stored)
            return Results.Error<PaginatedList<WeatherForecastDto>>(
                Results.BadGateway("Weather provider unavailable",
                    LogEventId.WeatherForecastServiceProviderUnavailable));   // F14; log id 14 Error
        // Refreshed, or Failed/NotFound with rows stored (id 13 logged) -> serve from DB
    }
    var offset = await _db.WeatherForecasts.AsNoTracking()
        .Where(wf => wf.LocationQuery == key)
        .OrderByDescending(wf => wf.FetchedAt)
        .Select(wf => wf.UtcOffsetSeconds)
        .FirstOrDefaultAsync(ct) ?? 0;
    var today = DateOnly.FromDateTime(now.UtcDateTime.AddSeconds(offset));   // F10 place-local
    var query = _db.WeatherForecasts.AsNoTracking()
        .Where(wf => wf.LocationQuery == key && wf.Date >= today)
        .OrderBy(wf => wf.Date);
    // CountAsync, Skip/Take, ToWeatherForecastDtos - as today (WeatherForecastService.cs:53-60, 76-84)
}
catch (Exception ex) { /* unchanged house style -> 500 id 10 (WeatherForecastService.cs:62-74) */ }
```

- Step 2.6.3 - `TryRefreshAsync(key, now, ct)` returns `Refreshed | NotFound | Failed`:
  1. **First**, load and track that key's existing rows (F3 ordering).
  2. `GeocodeAsync(key)`; `null` -> `NotFound`. The caller logs 12 (no rows) or 13 (rows).
  3. `GetDailyForecastAsync(lat, lon, ForecastDays)`.
  4. Map each day to `{ Date, TemperatureC = (int)Math.Round(d.TemperatureMaxC), Summary = WeatherCodeDescriptions.Describe(d.WeatherCode), Location = place.Name, LocationQuery = key, FetchedAt = now, UtcOffsetSeconds = result.UtcOffsetSeconds }`.
  5. `RemoveRange(loaded)`, `AddRange(new)`, `SaveChangesAsync`.

  Exceptions:
  - Any exception from steps 2-3 `when (!ct.IsCancellationRequested)` -> `Failed`.
  - On save, `catch (DbUpdateException ex) when (ex is DbUpdateConcurrencyException || ex.InnerException is DbException { SqlState: "23505" })` -> log 15, `Refreshed`.
  - Any other exception propagates to the outer catch -> 500.
- Step 2.6.4 - Unit tests: update the constructors in `WeatherForecastServiceTests.cs:23-25` and `WeatherForecastServiceValidationTests.cs:19-21` (`Substitute.For<IForecastProvider>()`, `new WeatherForecastOptions()`, `TimeProvider.System`, `WeatherForecastsQuery`). Add `GetAllAsync_ShouldReturnBadRequest_WhenLocationExceedsMax` -> 101 chars -> `ErrorCode.BadRequest`, id 11, the message literal, `provider.ReceivedCalls().Should().BeEmpty()`.
- Step 2.6.5 - Rewrite the Integration `WeatherForecastServiceTests` (AwesomeAssertions):
  - **Setup:** the constructor resets the fake and sets the clock to a fixed microsecond-aligned `Now = 2026-09-28T09:00:00Z`.
  - **Assertions:** every DB assertion reads through `DbContext.WeatherForecasts.AsNoTracking()`, because `TestBase.DbContext` is the service's own scoped context.
  - **Cleanup:** `DisposeAsync` (`:141-150`) becomes `await DbContext.WeatherForecasts.ExecuteDeleteAsync(ct)`. It bypasses tracked `Added` rows left by test i.
  - **Fixture sanity:** test a asserts `Services.GetRequiredService<IForecastProvider>().Should().BeOfType<FakeForecastProvider>()`.
  - **Expected values are literals.**

  Default fake: Athens `(37.98376, 23.72784)`, offset `10800`, 7 days from 2026-09-28, maxima `[30.6, -0.6, 22.5, 23.5, 10.0, 11.0, 12.0]`, codes `[61, 0, 3, 45, 95, 99, 4]`.
  - a `GetAllAsync_ShouldFetchAndStore_WhenNothingStored` -> 200, 7 items, all `Location "Athens"`; `fake.GeocodeNames == ["ATHENS"]`; `fake.ForecastArgs == [(37.98376, 23.72784, 7)]`; 7 DB rows with key `"ATHENS"`, `FetchedAt == Now`, `UtcOffsetSeconds == 10800`. A second call leaves forecast calls at 1.
  - b `GetAllAsync_ShouldServeStored_WhenFresh` -> rows `FetchedAt = Now-10min`; 200 with the stored rows; forecast and geocode calls 0.
  - c `GetAllAsync_ShouldReplaceRows_WhenStale` -> 7 rows `FetchedAt = Now-2h` with `TemperatureC 1`, on the **same dates** the fake returns.
    - Response temps: `[31, -1, 22, 24, 10, 11, 12]`.
    - Summaries: `["Slight rain","Clear sky","Overcast","Fog","Thunderstorm","Thunderstorm with heavy hail",null]`.
    - DB: 7 rows for the key, all with `FetchedAt == Now` and no `TemperatureC 1`.
  - d `GetAllAsync_ShouldServeStale_WhenRefreshFails`: Theory, exception ∈ {`HttpRequestException`, `TaskCanceledException`, `JsonException`, `FormatException`, `TimeoutException`} × thrown from {geocode, forecast} (10 cases). Stale rows; expect 200 with the stale rows, the throwing call count ≥ 1, and the DB rows unchanged (same Ids and temps).
  - e `GetAllAsync_ShouldReturnBadGateway_WhenRefreshFailsAndNothingStored`: the same 10-case Theory -> `ErrorCode.BadGateway`, id 14, `"Weather provider unavailable"`, 0 DB rows.
  - f `GetAllAsync_ShouldReturnNotFound_WhenGeocodingFindsNothingAndNothingStored` -> `ErrorCode.NotFound`, id 12, forecast calls 0, 0 DB rows.
  - g `GetAllAsync_ShouldExcludePastDaysInOrder_WhenYesterdayStored` -> fresh rows seeded in the order tomorrow, yesterday, today (offset 10800); expect dates `[today, tomorrow]`, `Total 2`.
  - h `GetAllAsync_ShouldReuseStoredRows_WhenLocationDiffersOnlyByCaseWhitespaceOrZeroWidth` -> fresh `"ATHENS"` rows; queries `" athens "` and `"Athens​"`; calls 0.
  - i `GetAllAsync_ShouldServeOtherWriterRows_WhenConcurrentRefreshConflicts`. Nothing stored. The forecast callback first inserts 7 rows for `"ATHENS"` on the same dates with `TemperatureC 99`, through `Services.CreateScope()`, then returns the default forecast. Expect: 200, all items `TemperatureC 99`, 7 DB rows, none with `31`. **Negative control:** with `.IsUnique()` removed, this test goes red (recorded via `red-green`).
  - j `GetAllAsync_ShouldPaginate_WhenItemsExceedPageSize` -> 2 fresh rows; page 1 size 1 is `[today]`, `HasNextPage true`, `Total 2`; page 2 is `[tomorrow]`.
  - k `GetAllAsync_ShouldReturnOnlyRequestedPlace_WhenTwoPlacesStored` -> fresh `"ATHENS"` rows plus `"PARIS"` rows (2 future, 1 past); query `Paris` -> `Total 2`, all `Location "Paris"`.
  - l `GetAllAsync_ShouldReturnEmpty_WhenRefreshFailsAndOnlyPastRowsStored` -> 200, 0 items, `Total 0`.
  - m `GetAllAsync_ShouldServeStale_WhenGeocodingFindsNothingButRowsStored` -> stale rows, geocode `null` -> 200 with the stale rows, forecast calls 0 (F16).
  - n `GetAllAsync_ShouldUsePlaceLocalToday_WhenOffsetShiftsDate`: Theory:
    - clock `2026-09-28T02:00Z`, offset `-14400`, rows 09-27 and 09-28 -> expect both
    - clock `2026-09-27T22:00Z`, offset `10800`, rows 09-27 and 09-28 -> expect `[09-28]`
  - s `GetAllAsync_ShouldRefreshOnlyWhenOlderThanStaleAge`: Theory on seeded `FetchedAt`:
    - `Now-60min` -> calls 0
    - `Now-60min-1µs` -> calls 1
    - mixed rows `Now-2h` + `Now-5min` -> calls 0 (latest wins)
- [x] Step 2.6.6 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration --filter-class "*WeatherForecastServiceTests"` -> expect `failed: 0`, `total: 36`; run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Unit --filter-class "*WeatherForecastService*"` -> expect `failed: 0`, `total: 3`

### Task 2.7: Controller binds `location`
**Files:** `src/NetCoreAngularApp.Template.Api/Controllers/WeatherForecastsController.cs`, `tests/NetCoreAngularApp.Template.Api.Tests.Unit/Controllers/WeatherForecastsControllerTests.cs`  -  **Blocked by:** previous  -  **Why:** SF3, SF6, SF9 at the HTTP edge
- Step 2.7.1 - `WeatherForecastsController.cs:28`: `GetAll([FromQuery] WeatherForecastsQuery request, CancellationToken ct)`. Add `[ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]` and `(StatusCodes.Status502BadGateway)` beside `:25-26`.
- Step 2.7.2 - In the tests, `:51-72` uses `WeatherForecastsQuery { Location = "Paris" }`, and the substitute matches that exact instance, so the query reaches the service unchanged. Add:
  - `GetAll_ShouldReturnNotFoundProblem_WhenServiceReturnsNotFound` -> status 404, `Title "NotFound"`
  - `GetAll_ShouldReturnBadGatewayProblem_WhenServiceReturnsBadGateway` -> status 502, `Title "BadGateway"`
- [x] Step 2.7.3 - Verify: run `dotnet test --project tests/NetCoreAngularApp.Template.Api.Tests.Unit --filter-class "*WeatherForecastsControllerTests"` -> expect `failed: 0`, `total: 3`

### Task 2.8: Remove the fake seed
**Files:** `src/NetCoreAngularApp.Template.Persistence/ApplicationDbContextInitialiser.cs`  -  **Blocked by:** previous  -  **Why:** SF15
- Step 2.8.1 - Remove the seed block (`:72-113`). `TrySeedAsync` becomes `Task.CompletedTask` with the `// Seed, if necessary` comment; `InitialiseDatabaseAsync` (`:24`) is unchanged. Drop the unused `using`s.
- [x] Step 2.8.2 - Verify: run `dotnet build NetCoreAngularApp.Template.sln` -> expect `0 Warning(s)`, `0 Error(s)`; run `git grep -n "Freezing\|Chilly" -- src` -> expect no output

### Verification Plan
- run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Unit` -> expect `failed: 0`
- run `dotnet test --project tests/NetCoreAngularApp.Template.Api.Tests.Unit` -> expect `failed: 0`
- run `dotnet test --project tests/NetCoreAngularApp.Template.Domain.Tests.Unit` -> expect `failed: 0`
- run `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` -> expect `failed: 0` (deploy checkpoint)
- run `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes` -> expect exit 0
- **Binding gate (F17, manual, network, recorded in `BUILD.md`):** run the Api (Development, local Postgres), then:
  - `curl -k "https://localhost:7292/api/weather-forecasts?location=Paris"` -> expect `200`, 7 `items`, all with `"location":"Paris"`, first `date` = Paris-local today
  - `curl -k "https://localhost:7292/api/weather-forecasts"` -> expect `"location":"Athens"`
  - `?location=zzqxqzzq` -> expect `404` with `"title":"NotFound"`
- Adversarial probe:
  - Malformed: tested - 2.2 #5-#10
  - Duplicated: tested - 2.2 #8 repeated date; 2.6 i concurrent writer with a negative control
  - Mis-cased: tested - 2.3 normalize theory; 2.6 h
  - Invisible characters: tested - 2.3 zero-width + NFD; 2.6 h (proven: the geocoder matches zero-width input)
  - Quoted/escaped: tested - 2.2 #3
  - Boundary magnitude: tested - 100/101 chars (2.3, 2.6.4), unknown/negative WMO codes (2.1), rounding midpoint/sign (2.6 c), stale boundary ±1µs (2.6 s), place-local day boundary (2.6 n), empty results (2.2 #2)
  - Wrong arity: n/a - a repeated `?location=` is bound to its first value by the framework; covered only by the manual gate (F17)
  - Reserved labels: n/a - no output vocabulary

## Phase 3: Client location column and docs
Status: Not started
_Slice: the user sees where each forecast is for; the docs match the new flow. It depends on Phase 2's shipped `location` field._   -   _Concern gates: Accessibility - the new column has a `<th>` header, `npm run lint` (templateAccessibility) is green, and the WCAG checklist is walked in review._

### Task 3.1: Location column
**Files:** `src/NetCoreAngularApp.Template.Client/src/app/app.component.ts`, `app.component.html`, `app.component.spec.ts`  -  **Blocked by:** Phase 2  -  **Why:** SF16
- Step 3.1.1 - Add `location: string | null;` to `WeatherForecast` (`app.component.ts:5-10`). The call at `:37` is unchanged.
- Step 3.1.2 - Add `<th>Location</th>` after Summary and `<td>{{ forecast.location }}</td>` (`app.component.html` table).
- Step 3.1.3 - Spec: the mock rows gain `location: 'Athens'` (Summary values stay `Mild`/`Warm`, distinct). New `should render the location column`, in this order:
  1. `fixture.detectChanges()` (this runs `ngOnInit`)
  2. `httpMock.expectOne('/api/weather-forecasts').flush({...})`
  3. `fixture.detectChanges()`
  4. assert the header texts include `'Location'` and the first row's last cell text is `'Athens'`

  Do not also call `component.ngOnInit()`: that makes a second, unflushed request, and `verify()` fails.
- [ ] Step 3.1.4 - Verify: run `npm --prefix src/NetCoreAngularApp.Template.Client run test:ci -- --include src/app/app.component.spec.ts` -> expect exit 0 and output containing `TOTAL: 3 SUCCESS`; run `npm --prefix src/NetCoreAngularApp.Template.Client run format:check` -> expect exit 0

### Task 3.2: Docs and Knowledge
**Files:** `docs/architecture.md`, `docs/domain-and-features.md`, `.claude/knowledge/threat-surface.md`, `.claude/knowledge/api-conventions.md`, `.claude/knowledge/glossary.md`  -  **Blocked by:** previous  -  **Why:** the drift ANALYSIS lists
- Step 3.2.1 - `docs/architecture.md:115-129`: the flow with outbound Open-Meteo and refresh on read. `docs/domain-and-features.md`:
  - `:39` params
  - `:93-98` service steps
  - `:145-160` seed section removed
  - `:181` becomes "Database initialization (migrations) happens at application startup in Development; there is no seeding."
- Step 3.2.2 - Knowledge files:
  - `threat-surface.md` "URL / SSRF trust": outbound to fixed Open-Meteo hosts, caller `location` escaped and normalized, no rate limit (residual)
  - `api-conventions.md` "Consumer contracts": the optional `location` param and field
  - `glossary.md`: add a `location key` line - the NFC-normalized, format-char-stripped, trimmed, upper-cased `location` that identifies stored forecasts
- [ ] Step 3.2.3 - Verify: docs only - no check (verification.json `docs`); state so in the PR

### Verification Plan
- run `npm --prefix src/NetCoreAngularApp.Template.Client run format:check` -> expect exit 0
- run `npm --prefix src/NetCoreAngularApp.Template.Client run lint` -> expect exit 0 and `All files pass linting.`
- run `npm --prefix src/NetCoreAngularApp.Template.Client run test:ci` -> expect exit 0 and `TOTAL: 3 SUCCESS`
- run `npm --prefix src/NetCoreAngularApp.Template.Client run build` -> expect exit 0, no budget error
- Adversarial probe:
  - Malformed: n/a - a string is rendered via escaping interpolation
  - Duplicated: n/a - no keyed collection
  - Mis-cased: n/a - rendered verbatim
  - Invisible characters: n/a - rendered verbatim
  - Quoted/escaped: tested by the framework - `{{ }}` HTML-escapes
  - Boundary magnitude: n/a - `null` renders an empty cell
  - Wrong arity: n/a - no input path
  - Reserved labels: n/a - no output vocabulary

## Out of Scope
| Item | Reason |
|------|--------|
| Rate limiting / auth on the endpoint | Residual DoS; needs an auth ADR (threat-surface.md Access control) |
| Pruning rows for keys never read again | Unbounded growth by distinct keys; refresh prunes per key only (F3) |
| Deleting existing local seed rows | Destructive; invisible (null key); the playbook says destructive last and alone |
| HTTP-level test tier | F17 - manual binding gate instead |
| Place-search UI | SF16 |
| Commercial Open-Meteo key | SF17 |
| Background refresh job | SF7 |
| Migrating the touched FluentAssertions test files | Opportunistic per anti-patterns.md |

## Deployment Plan
- **Pattern:** schema expand, then code. No dual-write, backfill or contract phase: nothing is replaced, and the contract change is additive (api-conventions Compatibility policy).
- **How prod applies migrations:** `azure-dev.yml:137-144` runs the EF bundle and then `azd deploy` in **one** workflow run. To keep schema and code in separate deploys, Phase 1 ships through its own run (its own PR/merge, or a run from the Phase 1 commit) and bakes before Phase 2 and 3 ship.
- **Stage 1 (Phase 1):**
  - Deploy: migration `AddForecastLocation`.
  - Rollback: `efbundle` / `dotnet ef database update 20250228133010_InitialMigration` (tested, Step 1.2.3).
- **Stage 2 (Phase 2+3):**
  - Deploy: the code.
  - Rollback: redeploy the previous build. The old code ignores the new columns but reads all rows unfiltered (every place, and past days) until the schema is also rolled back. Accepted: transient.
- **Thresholds:** kit defaults (migration-playbook.md).
