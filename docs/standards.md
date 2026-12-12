# Standards

Rules every change in this repository follows. One rule per `##` heading, so a review, a lint message or a commit can cite it by heading (for example `docs/standards.md#inject-the-clock`). Seeded from the factory spec ([`docs/factory/spec.md`](factory/spec.md) §4); review verdicts and retro add rules and grow the checks-to-build list at the end.

Each rule says what to do, where it lives in the code today, and what enforces it. "Enforced by: review" means no automated check exists yet; the rule is on the checks-to-build list.

Style and naming conventions (braces, `_camelCase`, `ct`, test names, and so on) live in [`AGENTS.md`](../AGENTS.md) and `.editorconfig`; this file holds the design rules.

## Inject the clock

Never read the current time directly (`DateTime.Now`, `DateTime.UtcNow`, `DateTimeOffset.UtcNow`). Take a `TimeProvider` through the constructor and call `GetUtcNow()`, so tests can pass a fake clock.

- Registered once: `services.AddSingleton(TimeProvider.System)` in `src/NetCoreAngularApp.Template.Infrastructure/DependencyInjection.cs`.
- Example: `src/NetCoreAngularApp.Template.Persistence/Interceptors/AuditableEntityInterceptor.cs`.
- Known exception: seed data in `src/NetCoreAngularApp.Template.Persistence/ApplicationDbContextInitialiser.cs` uses `DateTime.UtcNow`; do not copy it into services.
- Enforced by: review.

## Errors travel as results

Expected failures (not found, validation, upstream down) are values, not exceptions. Application services return `IResult<T>` built with the `Results` factory (`src/NetCoreAngularApp.Template.Domain/Common/Results.cs`); a caught exception becomes `Results.InternalServerError<T>(ex, LogEventId.X)`. Mapping to HTTP happens in one place only: `ResultExtensions.AsActionResult()` (`src/NetCoreAngularApp.Template.Api/Extensions/ResultExtensions.cs`), which turns `ErrorCode` into the status code and RFC 7807 ProblemDetails ([`docs/architecture.md`](architecture.md), Error Handling).

- Controllers do not build status codes or `ProblemDetails` by hand; they end in `.AsActionResult()`.
- Application and Domain do not reference ASP.NET Core types.
- Enforced by: `arch` (no `Microsoft.AspNetCore` type in Domain or Application; a `const` such as `StatusCodes.Status404NotFound` is inlined at compile time and escapes it), review (controllers).

## One transaction per request

A request that writes saves once: build up the changes on `IApplicationDbContext`, then call `SaveChangesAsync(ct)` once at the end of the service method. Do not call `SaveChangesAsync` in a loop or from helpers, and do not open explicit transactions unless one request truly spans more than one `SaveChangesAsync`; then wrap them in a single transaction and say why in a comment.

- Enforced by: review.

## No query inside a loop

Do not run a database query per item (`foreach` with `await ... FirstOrDefaultAsync(...)` inside). Load what the loop needs in one query (`Where(x => ids.Contains(x.Id))`, a join, or `Include`) and work in memory.

- Enforced by: review.

## Paginate every list endpoint

Every endpoint that returns a collection takes a `BasePaginationQuery` (`Page`, `PageSize`) and returns `PaginatedList<T>` (`src/NetCoreAngularApp.Template.Application/Common/Models/`). Count and page in the database (`CountAsync`, then `Skip`/`Take` before `ToListAsync`), never in memory.

- Example: `WeatherForecastService.GetAllAsync` and `GET api/weather-forecasts`.
- Enforced by: review.

## Parse at the edge

Untrusted input is checked once, where it enters: controllers (model binding, data annotations, explicit checks) reject bad input with a validation error before calling Application. Application services trust their arguments and do not re-validate them.

- Today: `BasePaginationQuery` checks `Page` from 1 to 1,000,000 and `PageSize` from 1 to 100 with data annotations; an out-of-range value returns 400 before the service is called.
- Enforced by: review.

## Bound numbers by what they feed

A numeric input's range is chosen with the arithmetic it feeds in view, not just its type: `Range(1, int.MaxValue)` on `Page` let `(Page - 1) * PageSize` overflow `int` into a negative offset (PR #176; the maintainer and the review both had to catch it). Pick an upper bound under which every product and sum computed from it fits, and test the bound and one past it.

- Enforced by: review.

## One definition per enum

Each enum is defined once, in Domain (example: `ErrorCode` in `src/NetCoreAngularApp.Template.Domain/Common/ErrorCode.cs`). The client never re-declares its values by hand from memory; it mirrors the API contract (the DTO and its serialized form), and a change to the enum updates the mirror in the same PR.

- Client types that mirror DTOs: interfaces in `src/NetCoreAngularApp.Template.Client/src/app/` (see `AGENTS.md`, Angular).
- Enforced by: review.

## Layer direction

Dependencies point inward only, as in [`docs/architecture.md`](architecture.md): Domain depends on nothing; Application on Domain; Infrastructure and Persistence on Application; Api on all of them. No Application type references `NetCoreAngularApp.Template.Infrastructure` or `NetCoreAngularApp.Template.Persistence`; Application reaches the database only through `IApplicationDbContext`.

- Enforced by: `tests/NetCoreAngularApp.Template.Architecture.Tests` (NetArchTest.Rules over the compiled Domain and Application assemblies: no dependency on an outer layer's namespace, every type under its own layer's namespace, project references only inward): the `arch` id of `scripts/check.sh`, locally and in the PR check; plus `ProjectReference`s (MSBuild refuses cycles).

## Derive, do not store

A value computable from other stored values is computed, not persisted or copied. Example: `WeatherForecast.TemperatureF` is an expression-bodied property derived from `TemperatureC` (`src/NetCoreAngularApp.Template.Domain/Entities/WeatherForecast.cs`) and has no column. Store a derived value only for a measured performance reason, stated in a comment, with one place that keeps it in sync.

- Enforced by: review.

## Every unit has tests

Each Application feature folder (`src/NetCoreAngularApp.Template.Application/<Feature>/`) has tests under the same folder name in `tests/NetCoreAngularApp.Template.Application.Tests.Unit/` or `.Integration/`; each Domain entity (`src/NetCoreAngularApp.Template.Domain/Entities/<Entity>.cs`, or a `<Entity>/` folder) has `tests/NetCoreAngularApp.Template.Domain.Tests.Unit/Entities/<Entity>Tests.cs` (or tests under `Entities/<Entity>/`). Write the first test with the first code of a new unit. Examples: `Application.Tests.Unit/Common/Models/PaginatedListTests.cs`, `Domain.Tests.Unit/Entities/WeatherForecastTests.cs`.

- A unit counts as tested when a `*Tests.cs` file exists there; whether the tests assert enough is review's call, helped by mutation on the diff: the factory review posts Stryker.NET's surviving mutants on changed code (`scripts/factory/mutation-step.ts`).
- Enforced by: `scripts/check-unit-tests.sh`, the `unit-tests` id of `scripts/check.sh`; a failure prints a first test to start from.

## Checks to build

Rules and brakes with no automated check yet. Review verdicts ("rules wanted and not found") and retro add lines here; a line goes away when its check lands. Lines in `code` font are ids `scripts/check.sh` will get (spec §4); the others have no id yet.

| Check | Guards | Planned carrier |
| --- | --- | --- |
| ASP.NET Core constants in Domain or Application | [Errors travel as results](#errors-travel-as-results): `arch` reads IL, so a `const` such as `StatusCodes.Status404NotFound` is inlined and escapes it; the `Microsoft.AspNetCore.App` framework reference it needs does not | Architecture test that the Application and Domain projects carry no `Microsoft.AspNetCore.App` `FrameworkReference` |
| Clock | [Inject the clock](#inject-the-clock) | Banned-API analyzer (`BannedSymbols.txt` for `DateTime.Now`/`UtcNow`, `DateTimeOffset.Now`/`UtcNow`) outside seed data |
| Pagination bounds | [Parse at the edge](#parse-at-the-edge), [Paginate every list endpoint](#paginate-every-list-endpoint) | Range validation on `BasePaginationQuery` plus an API test that a list endpoint rejects `PageSize=0` |
| HTTP endpoint tests | [Parse at the edge](#parse-at-the-edge) (PR #176: the maintainer asked for a 400 test over HTTP; the integration project has no Api reference or `WebApplicationFactory`, so unit tests prove only the annotations) | Decide which test project references Api and hosts the `WebApplicationFactory`; then a test that `page=0` and `pageSize=0` each return 400 |
