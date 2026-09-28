# Real weather forecasts from Open-Meteo - Analysis
**Ticket:** -  -  **Type:** feature  -  **Analysed on:** feature/domain-tests-awesomeassertions  -  **Approved:** Orestis-Ierotheos Meikopoulos - 2026-09-27  -  **Updated:** 2026-09-27

## Summary
`GET /api/weather-forecasts` today returns 5 invented rows seeded in Development only. The change fetches real daily forecasts from Open-Meteo for a place name. It geocodes the name, stores the results in the existing `weather_forecasts` table and serves them from there, refreshing on read when older than 1h and falling back to stored data when upstream fails. Lane verdict: not offered - the change adds the app's first outbound HTTP call (security-sensitive surface, `threat-surface.md` "URL / SSRF trust: no outbound calls"), changes the DB schema, and had open business questions.

## Settled Facts - planning builds within these
- SF1: Data source is Open-Meteo: forecast `https://api.open-meteo.com/v1/forecast` (lat/lon) and its Geocoding API for place names.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`; endpoint per open-meteo.com/en/docs, fetched 2026-09-27)
- SF2: Fetched forecasts are stored in the DB; the endpoint serves stored rows (fetch-and-store, not live passthrough).   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF3: Place comes from a new optional query param `location` (free-text place name) on the existing `GET /api/weather-forecasts`; absent -> configured default place.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF4: Default place is Athens, configurable.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF5: Geocoding with several matches -> first (top) result is used.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF6: Geocoding with zero matches -> `404` NotFound ProblemDetails.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF7: Freshness: a read refreshes a place's data from Open-Meteo when its stored data is older than 1h (configurable); no background job.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF8: Upstream failure with stored rows for the place -> `200` with the stored (stale) rows.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF9: Upstream failure with nothing stored for the place -> `502` Bad Gateway ProblemDetails.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF10: 7 forecast days are fetched per place.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF11: A read returns only rows dated today onward for the place; past rows are never returned.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF12: `temperatureC` = daily max temperature (`temperature_2m_max`); `temperatureF` stays derived from it.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF13: `summary` = text description of the day's WMO `weather_code`.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF14: Response rows gain one new optional field `location` (the resolved place name); no other field is added, removed, renamed or retyped.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF15: The 5 invented seed rows are removed; no fake data remains.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF16: Client shows a location column; it still calls without params (default place). No place-search UI.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF17: Usage is non-commercial (Open-Meteo free tier); no API key, no new secret.   (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)
- SF18: Pagination contract (`page`, `pageSize`, `PaginatedList` shape, 400 on invalid) is unchanged.   (`fact - Application/Common/Models/BasePaginationQuery.cs:11-24`; api-conventions.md Pagination)
- ruled out: live passthrough without DB, and a separate new endpoint - user chose fetch-and-store in the existing endpoint.

## Cross-cutting concerns
Concern set: `.claude/knowledge/concern-set.md` (large work - multi-layer, schema, first outbound call).

| Concern | Applies? | Verification gate | Owner |
|---|---|---|---|
| Security / auth | yes - new `location` input + outbound calls driven by unauthenticated callers | threat-surface walked (inputs, URL/SSRF trust, abuse of outbound calls); auth ADR not triggered - no user data exposed or mutated | Orestis-Ierotheos Meikopoulos |
| Schema change | yes - stored rows need place (and fetch time for SF7) | migration in `src/NetCoreAngularApp.Template.Migrations`; Integration tier green | Orestis-Ierotheos Meikopoulos |
| Accessibility | yes - new table column | WCAG 2.1 AA checklist walked in review (column header) | Orestis-Ierotheos Meikopoulos |
| Batch / background reliability | no - SF7 rules out a background job | - | - |

## Current State
- Layer chain (architecture.md): `WeatherForecastsController.GetAll` (`Api/Controllers/WeatherForecastsController.cs:27-32`) -> `IWeatherForecastService.GetAllAsync` (`Application/WeatherForecasts/Interfaces/IWeatherForecastService.cs:11-14`) -> `WeatherForecastService` validates pagination (`Services/WeatherForecastService.cs:37-42`), counts and pages `IApplicationDbContext.WeatherForecasts` (`:49-60`), catches any exception -> 500 with `LogEventId.WeatherForecastServiceGetAllFailed` (`:62-74`), maps via `ToWeatherForecastDtos` (`Mappings/WeatherForecastExtensions.cs:11-34`).
- The query has no filter and no ordering (`WeatherForecastService.cs:49-57`).
- Entity: `WeatherForecast : BaseEntity` - `Date`, `TemperatureC`, computed `TemperatureF`, `Summary` (`Domain/Entities/WeatherForecast.cs:6-15`); Guid `Id` (`Domain/Common/BaseEntity.cs:9`). Table `weather_forecasts` columns `id, date, temperature_c, summary` (`Migrations/Migrations/20250228133010_InitialMigration.cs:15-21`). `TemperatureF` ignored by EF (`Persistence/Configurations/WeatherForecastConfiguration.cs:12-13`).
- DTO mirrors the entity (`Application/WeatherForecasts/Dtos/WeatherForecastDto.cs:5-16`).
- Seed: 5 invented rows when the table is empty (`Persistence/ApplicationDbContextInitialiser.cs:74-113`), run only in Development together with auto-migrate (`Api/Program.cs:30-35`). Outside Development nothing is seeded.
- Outbound HTTP: none today. `ConfigureHttpClientDefaults` adds standard resilience + service discovery to every `HttpClient` (`ServiceDefaults/Extensions.cs:29-36`); OTel HttpClient instrumentation is on (`:67`, `:74`). `TimeProvider.System` is registered (`Infrastructure/DependencyInjection.cs:14`). Infrastructure registers only `IUser` and `TimeProvider` (`:12-14`).
- Error codes available: `NotFound = 404`, `BadGateway = 502` (`Domain/Common/ErrorCode.cs:8,11`); `Results.NotFound<T>` exists (`Domain/Common/Results.cs:42`), `Results.BadGateway` exists only non-generic (`Results.cs:126`); generic `Results.Error<T>` exists (`:157`).
- LogEventIds: 10, 11 only (`Domain/Constants/LogEventId.cs:9-13`).
- Client: `app.component.ts:37` GETs `/api/weather-forecasts` with no params, reads `items` (`:40`); interface has `date, temperatureC, temperatureF, summary` (`:5-10`), no `id`. Template renders 4 columns (`app.component.html` table head/body). Spec pins the URL and flush shape (`app.component.spec.ts:59-69`). Proxy context already covers the route (`src/proxy.conf.js` `context: ['/api/weather-forecasts']`).

## Impact - what it affects
Ranked safest -> riskiest. All shared code; one target (targets-variants.md).

1. **Client** (`app.component.ts`, `.html`, `.spec.ts`) - 1 consumer, self-contained. Adds a field + column; spec mock rows lack `location` (still passes, optional). Low risk.
2. **DTO + mapping** (`WeatherForecastDto.cs`, `WeatherForecastExtensions.cs`) - consumers: service (`WeatherForecastService.cs:79-80`), unit tests `WeatherForecastDtoTests`, `WeatherForecastExtensionsTests` (4 facts). Additive field. Low.
3. **Seed removal** (`ApplicationDbContextInitialiser.cs:70-114`) - dev-only path; `docs/domain-and-features.md:145-160` documents it (drift once removed). Low.
4. **Entity + EF config + migration** (`WeatherForecast.cs`, `WeatherForecastConfiguration.cs`, new migration) - schema change (concern-set gate). New non-null columns on a table with existing dev rows need a default or data handling. Consumers: `IApplicationDbContext.cs:10`, Integration tests (`WeatherForecastServiceTests.cs` 2 facts insert rows without place - `:28-60`, `:89+`), Domain `WeatherForecastTests`. Medium.
5. **Service `GetAllAsync`** (`WeatherForecastService.cs:32-85`) - core behaviour rewrite: geocode, staleness check, fetch, upsert, filter by place + today onward (today = which timezone is planning's), new 404/502 paths. Consumers: controller, Application unit tests (`WeatherForecastServiceTests.cs:17`, `WeatherForecastServiceValidationTests.cs:16`), Integration tests (2), Api unit `WeatherForecastsControllerTests.cs:48`. Interface signature changes (new place input) -> all mocks/fakes in those tests. Medium-high.
6. **Outbound HTTP client (new)** - first outbound call; Application references only Domain (architecture.md rule), so where the client lives is planning's. Inherits global resilience handler (`ServiceDefaults/Extensions.cs:32`) - retries add latency inside the request path (SF7). Tests must not hit real Open-Meteo (testing: external deps controlled). High.
7. **Security surface** - unauthenticated caller controls `location` -> each new name can trigger 2 outbound calls (geocode + forecast) and a DB write; no auth, no rate limit (threat-surface.md Access control). Upstream host fixed (not caller-supplied) so SSRF limited to query-string content. Stored-row growth unbounded by distinct names. Highest.

Leave alone: `ServiceDefaults/Extensions.cs` (shared by every service; defaults already fit), `BasePaginationQuery` (SF18), `GlobalExceptionHandler`.

## Edge Cases & Caveats
- **Concurrency:** two simultaneous stale reads for one place both fetch and write - duplicate rows possible without a uniqueness rule (place + date).
- **"Today":** server UTC vs place-local date can differ near midnight; Open-Meteo returns dates in the requested `timezone`.
- **Place identity:** "athens", "Athens", "Athens, GR" may resolve to the same place; SF5 top match means the resolved name/coords, not the raw input, identify stored data - how is planning's.
- **Stale shrink:** under a long outage, SF8 + SF11 return fewer than 7 rows each day. Once every stored row is past, the place has rows stored but none returnable. Read literally, SF9 ("nothing stored") does not fire, so the result is an empty `200`. Raised at review, but the analysis was approved without an explicit choice. The literal SF9 therefore stands: empty `200`. Planning should re-confirm this if it matters.
- **Existing dev rows:** seed rows already in local DBs have no place; they never match a place filter (effectively orphaned) unless migration handles them.
- **Glossary drift:** `glossary.md` defines "location (weather forecast)" as optional free-text place name; code has no such field today. This change realises it; SF14 exposes the resolved name.
- **Docs drift after change:** `docs/architecture.md:115-129` (flow, no outbound), `docs/domain-and-features.md:39,93-98,145-160,181`, `threat-surface.md` "no outbound calls", README feature list `README.md:24` ("seeding").
- **Open-Meteo terms:** free tier is non-commercial (SF17); forks used commercially need a key. Rate limits not stated in fetched docs - hypothesis: daily cap exists on the free tier.
- **Offline dev:** with seed removed (SF15), first local run without network -> 502 (SF9).
- **Mapping WMO codes:** code -> text table is static data (WMO 4677 subset used by Open-Meteo).

## Key Files
| File | Role |
|---|---|
| `src/NetCoreAngularApp.Template.Api/Controllers/WeatherForecastsController.cs` | Entry point; gains `location` query input |
| `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Services/WeatherForecastService.cs` | Core behaviour: fetch/refresh/serve |
| `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Interfaces/IWeatherForecastService.cs` | Service contract; signature changes |
| `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Dtos/WeatherForecastDto.cs` | Response row; `location` added |
| `src/NetCoreAngularApp.Template.Application/WeatherForecasts/Mappings/WeatherForecastExtensions.cs` | Entity -> DTO mapping |
| `src/NetCoreAngularApp.Template.Domain/Entities/WeatherForecast.cs` | Entity; place + fetch time |
| `src/NetCoreAngularApp.Template.Domain/Constants/LogEventId.cs` | New failure event ids |
| `src/NetCoreAngularApp.Template.Persistence/Configurations/WeatherForecastConfiguration.cs` | EF mapping |
| `src/NetCoreAngularApp.Template.Persistence/ApplicationDbContextInitialiser.cs` | Seed removal |
| `src/NetCoreAngularApp.Template.Migrations/Migrations/` | New migration |
| `src/NetCoreAngularApp.Template.Infrastructure/DependencyInjection.cs` | Likely home for outbound client registration |
| `src/NetCoreAngularApp.Template.ServiceDefaults/Extensions.cs` | HttpClient defaults (read, don't touch) |
| `src/NetCoreAngularApp.Template.Client/src/app/app.component.{ts,html,spec.ts}` | UI column |
| `tests/*WeatherForecast*` (Domain 1, Application unit 4 files, Api unit 1, Integration 1) | Tests to update |
