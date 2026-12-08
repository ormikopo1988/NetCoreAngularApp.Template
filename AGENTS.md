# AGENTS.md

This file provides guidance to any coding agent (e.g., Claude Code) when working with code in this repository.

## Project Overview

Full-stack .NET 10 + Angular 21 template following Clean Architecture. PostgreSQL database, .NET Aspire orchestration, Azure deployment.

## Quick Reference

- **Solution**: `NetCoreAngularApp.Template.sln`
- **SDK**: .NET 10.0.100 (`global.json`), Node 24.x
- **Database**: PostgreSQL 17 (snake_case naming via EFCore.NamingConventions)
- **Package versions**: Centralized in `Directory.Packages.props`
- **Build strictness**: Warnings as errors, all analyzers enabled (`Directory.Build.props`)
- **Clean tree**: build and tests must leave `git status --porcelain` empty (CI enforces)
- **Standards**: design rules in [`docs/standards.md`](docs/standards.md), one per `##` heading. Read it before designing a change; cite rules by heading in reviews and commits; a missing rule you wanted goes on its **Checks to build** list

## Architecture (Clean Architecture)

```
Api (Presentation) → Infrastructure → Application → Domain
                   → Persistence    → Application → Domain
```

- **Domain**: Entities, `IResult<T>`, `Error`, constants. No project dependencies.
- **Application**: Services, DTOs, mappers, pagination. Depends on Domain.
- **Persistence**: EF Core DbContext, configurations, interceptors. Depends on Application.
- **Infrastructure**: Identity (`IUser`), telemetry. Depends on Application.
- **ServiceDefaults**: Aspire-style cross-cutting host defaults — OpenTelemetry (Azure Monitor exporter), default health checks, resilience handlers. Exposes `AddServiceDefaults()` / `AddDefaultHealthChecks()` / `MapDefaultEndpoints()` (`/health`, `/alive`). Consumed by Api and AppHost.
- **Api**: Controllers, global exception handler, DI composition root. References all layers.
- **Client**: Angular SPA. Builds to `Api/wwwroot/`.

Dependency rule: `docs/standards.md#layer-direction`, checked by `arch` (Checks).

## Other Commands

The checks (build, tests, format, lint) are in **Checks** below.

```bash
# Run a single test by name
dotnet test tests/NetCoreAngularApp.Template.Api.Tests.Unit --filter "FullyQualifiedName~GetAll_ShouldReturnForecasts_WhenCalled"

# Run the app locally — Aspire (recommended; orchestrates API + Client + PostgreSQL + AppInsights)
dotnet run --project src/NetCoreAngularApp.Template.AppHost

# Run the app locally — Docker Compose (API + PostgreSQL + SonarQube)
docker compose up --build

# Run the API standalone (needs a local PostgreSQL — quick spin-up below)
docker run --name postgres -p 5432:5432 -e POSTGRES_PASSWORD=postgres -d postgres:17
dotnet run --project src/NetCoreAngularApp.Template.Api

# Fix formatting found by the `format` / `prettier` checks
dotnet format ./NetCoreAngularApp.Template.sln --no-restore
cd src/NetCoreAngularApp.Template.Client && npm run format

# Angular tests in watch mode (opens Chrome)
cd src/NetCoreAngularApp.Template.Client && npm test

# EF Core migrations (from repo root)
dotnet tool restore   # dotnet-ef pinned in .config/dotnet-tools.json
dotnet ef migrations add <Name> --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api
dotnet ef database update --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api
```

## Checks (run before you push)

Run them all with `scripts/check.sh` (Bash: Linux or Git Bash) from a committed tree. It runs every id below except `npmci` (set-up, run it yourself first), in this order, runs past failures, and prints only failures, each with a `run:` or fix line; full logs go to a temp folder. `scripts/check.sh --list` prints the ids; `scripts/check.sh format eslint` runs only those; `--quick` skips `test-int`, `ngtest` and `ngbuild`. Exit 0 = all passed, 1 = a check failed, 2 = bad usage. `clean` fails on any uncommitted change, so commit before the full run.

CI (`.github/workflows/build.yml`) runs `npm ci` and then `scripts/check.sh` (every id, same order) on every PR to `main` and `factory`, with no path filter; its job `Build code, run tests and analyze codebase` is the status check to require in the branch ruleset (the owner adds it: trial repository at spec §7 step 9, this repository at step 26). To run one by hand, run from the repository root unless the command says `cd`, and set `GITHUB_ACTIONS=true` for the Release build so it matches CI (see Symptoms; `scripts/check.sh` does this).

Durations measured 2026-12-07 in a fresh clone on the owner's laptop (Windows 11, Git Bash, Docker running): cold = first run in the clone, warm = second run. CI = PR #51's Build run on `ubuntu-latest` (npm cache warm); `-` = runs in CI, not yet timed there.

| # | Id | Command | Cold | Warm | CI |
| --- | --- | --- | --- | --- | --- |
| 1 | `npmci` | `cd src/NetCoreAngularApp.Template.Client && npm ci --ignore-scripts --no-audit --no-fund` (npm 11; under npm 10 use `npx -y npm@11 ci ...`) | 160 s | 160 s | 11 s |
| 2 | `restore` | `dotnet restore ./NetCoreAngularApp.Template.sln` | 5 s | 3 s | 86 s ¹ |
| 3 | `build` | `dotnet build ./NetCoreAngularApp.Template.sln -c Release --no-restore` | 144 s | 11 s | ¹ |
| 4 | `test-unit` | `dotnet test tests/NetCoreAngularApp.Template.{Domain,Application,Api}.Tests.Unit -c Release --no-restore --no-build` (one call per project) | 13 s | 10 s | ¹ |
| 5 | `test-int` | `dotnet test tests/NetCoreAngularApp.Template.Application.Tests.Integration -c Release --no-restore --no-build` (Docker; `postgres:17` already pulled) | 13 s | 10 s | ¹ |
| 6 | `format` | `dotnet format ./NetCoreAngularApp.Template.sln --verify-no-changes --no-restore` | 27 s | 21 s | 15 s |
| 7 | `prettier` | `cd src/NetCoreAngularApp.Template.Client && npm run format:check` | 5 s | 1 s | <1 s |
| 8 | `eslint` | `cd src/NetCoreAngularApp.Template.Client && npm run lint` | 31 s | 3 s | 1 s |
| 9 | `ngtest` | `cd src/NetCoreAngularApp.Template.Client && npm run test:ci` (needs Chrome) | 82 s | 10 s | 20 s |
| 10 | `ngbuild` | `mkdir -p src/NetCoreAngularApp.Template.Api/wwwroot && cd src/NetCoreAngularApp.Template.Client && npm run build` | 17 s | 8 s | 4 s |
| 11 | `filesize` | `scripts/check-file-size.sh`: tracked and untracked (not ignored) files over 5000 tokens (bytes/4) fail; exempt lock files, `*.Designer.cs`, `*ModelSnapshot.cs`, the dashboard bicep, `docs/factory/*.md` | <1 s | <1 s | - |
| 12 | `arch` | `dotnet test tests/NetCoreAngularApp.Template.Architecture.Tests -c Release --no-restore --no-build` (NetArchTest) | - | 2 s ³ | ¹ |
| 13 | `ef-pending` | `dotnet tool restore && dotnet tool run dotnet-ef migrations has-pending-model-changes -p src/NetCoreAngularApp.Template.Migrations -s src/NetCoreAngularApp.Template.Api` (pinned `dotnet-ef`, never a global one) | 10 s ³ | 6 s | - |
| 14 | `secrets` | `scripts/check-secrets.sh`: gitleaks over the commits since the merge base with `main`, plus staged and unstaged changes (not untracked files); `gitleaks` from PATH (v8.19+), else Docker image `zricethezav/gitleaks:v8.30.1` (pinned, see `docs/tech-stack.md`); `--all` scans full history | 8 s ² | 8 s | - |
| 15 | `clean` | `git status --porcelain` prints nothing | 1 s | 1 s | <1 s |

¹ Measured before CI ran `scripts/check.sh` (#24): CI ran restore, build and all backend tests in one SonarCloud-wrapped step, 86 s together. Whole list warm, without `npmci`: about 80 s on the laptop, about 2 min in CI. `npm ci` deletes `node_modules` first, so it costs the same every time; skip it when `package-lock.json` has not changed (the solution build runs `npm install --no-save` itself when `node_modules` is missing or `package.json` changed). CI also runs Snyk (about 20 s) and SonarCloud when their tokens are set.

² Docker with the gitleaks image already pulled, measured 2026-12-08. Accepted findings go in `.gitleaksignore` by fingerprint (a protected path: a human adds them).

³ `check.sh` adds `-c Release`, plus `--no-build` after `build` in the same run. Measured 2026-12-08.

**Pre-commit hook.** `.githooks/pre-commit` runs `dotnet format whitespace` on staged `.cs` files, Prettier on staged client files and `scripts/check-file-size.sh` on all staged files (about 2 s) and refuses the commit on a failure, printing the fix command. `dotnet restore` (or any build that restores) installs it by setting `core.hooksPath=.githooks`, except when `GITHUB_ACTIONS` is set. Check it is active: `git rev-parse --git-path hooks` prints `.githooks`. It checks the working-tree copy of each staged file; the full `format` check also covers analyzer style rules the hook skips.

## Documents to leave alone

**Protected paths** (spec §6 item 8): `.github/**`, `.githooks/**`, `scripts/check*.sh`, `scripts/ratchets/**`, `Directory.Build.targets`, `.gitleaksignore`, `docs/factory/**`. A factory run never changes these, whatever the issue says; its push is refused. If a task needs one changed, stop and hand it to a human.

Leave the rest of this list alone unless the issue you are working on names the file:

| Path | Why |
| --- | --- |
| `docs/standards.md` | Do not weaken or delete a rule to make a change pass. Adding a line to **Checks to build** is fine. |
| `src/NetCoreAngularApp.Template.Client/package-lock.json` | Changes only on purpose, with `npm install` under npm 11 (Node 24). Never commit a lock rewritten by a build. |
| `src/NetCoreAngularApp.Template.Migrations/Migrations/*` | Generated by `dotnet ef`. Add a new migration; never hand-edit `*.Designer.cs`, `ApplicationDbContextModelSnapshot.cs` or an existing migration. |
| `infra/core/monitor/applicationinsights-dashboard.bicep` | Generated dashboard template. |
| `LICENSE` | Legal text. |

## Symptoms

| Symptom | Cause | Fix |
| --- | --- | --- |
| `npm ci` fails with `EUSAGE` and `Missing: chokidar@4.0.3 from lock file` | Local npm 10 (Node 22); the lock was written by npm 11 (Node 24) | Use Node 24, or `npx -y npm@11 ci --ignore-scripts --no-audit --no-fund`. Do not run `npm install` to "fix" the lock |
| `git status` shows `package-lock.json` modified after a build or install | `npm install` ran under a different npm version | `git checkout -- src/NetCoreAngularApp.Template.Client/package-lock.json` |
| A local Release build modifies `.cs` files | `DotnetFormatOnBuild` in `Directory.Build.targets` runs `dotnet format` on Release builds outside GitHub Actions | Set `GITHUB_ACTIONS=true` for the build, or build Debug; then run `format` on purpose |
| `dotnet format --verify-no-changes` reports `WHITESPACE` on every line of a file | Line endings: `.editorconfig` wants CRLF for C#; the file was written with LF | `dotnet format ./NetCoreAngularApp.Template.sln --no-restore`; `.gitattributes` keeps `*.cs` CRLF on checkout |
| `dotnet restore` fails with `NU1901`-`NU1904` (audit) | A package has a known advisory; audit warnings are errors | Bump the package in `Directory.Packages.props` past the advisory; do not suppress the audit |
| Build fails on an analyzer warning (`CA*`, `IDE*`, `S*`) | `TreatWarningsAsErrors` and `AnalysisMode All` in `Directory.Build.props` | Fix the code; do not add `#pragma` or `NoWarn` |
| Angular build crashes with `TS500` `ENOENT` under `obj/Debug` | MSBuild output landed inside the client folder | Keep `BaseIntermediateOutputPath` in the `.esproj` (see Angular below) |
| Integration tests fail before any test runs, Testcontainers cannot reach Docker | Docker is not running | Start Docker; unit tests (step 4) do not need it |
| `npm run test:ci` cannot start the browser | No Chrome or Chromium installed | Install Chrome, or set `CHROME_BIN` to a Chromium binary |
| `ef-pending`: `Changes have been made to the model since the last migration` | Model changed with no migration | Add one (`dotnet ef migrations add`, Other Commands) |
| `dotnet ef` warns its version is older than the runtime | A global `dotnet-ef` ran, not the pinned one | `dotnet tool restore` |
| `git rev-parse --git-path hooks` prints `.git/hooks`; commits are not checked | Restore has not run in this clone, or ran with `GITHUB_ACTIONS` set | `dotnet restore ./NetCoreAngularApp.Template.sln`, or `git config core.hooksPath .githooks` |
| `clean` step lists a file after tests | A build or test wrote into the repository | Delete the output and add it to `.gitignore`, or make the test write to a temp folder |

## Coding Conventions

C# style (file-scoped namespaces, braces, no `this.`, CRLF, using order, expression- vs block-bodied members) lives in `.editorconfig`; the `build` and `format` checks fail on it, and `dotnet format` fixes most of it.

### Naming

| Element | Convention | Example |
|---------|------------|---------|
| Private fields | `_camelCase` | `_logger`, `_applicationDbContext` |
| CancellationToken param | Always `ct` | `CancellationToken ct` |
| DTOs | `[Entity]Dto` | `WeatherForecastDto` |
| Mapper extensions | `[Entity]Extensions` | `WeatherForecastExtensions` |
| API routes | `api/kebab-case` | `api/weather-forecasts` |
| Database tables/columns | snake_case (automatic) | `weather_forecasts`, `temperature_c` |
| Test classes | `[ClassUnderTest]Tests` | `WeatherForecastsControllerTests` |
| Test methods | `Method_ShouldExpected_WhenCondition` | `GetAll_ShouldReturnForecasts_WhenCalled` |
| LogEventId constants | `PascalCase`, grouped by feature | `WeatherForecastServiceGetAllFailed` |

### Namespaces

Follow folder structure: `NetCoreAngularApp.Template.[Layer].[Feature].[Responsibility]`

Example: `NetCoreAngularApp.Template.Application.WeatherForecasts.Services`

## Key Patterns

### Result Pattern

Rule: `docs/standards.md#errors-travel-as-results`. Factory methods: `Results.Ok()`, `Results.NotFound()`, `Results.ValidationFailed()`, `Results.InternalServerError()`, `Results.Unauthorized()`, `Results.BadGateway()`, `Results.Error()`. Error responses are RFC 7807 ProblemDetails with `traceId` and `eventId` in extensions.

### DI Registration

Each layer exposes `Add[Layer]()` extension on `IServiceCollection` in a `DependencyInjection.cs` file. Composed in `Program.cs`:

```csharp
builder.Services
    .AddPresentation(builder.Configuration)
    .AddApplication()
    .AddPersistence(builder.Configuration)
    .AddInfrastructure();
```

### Service Layer

- Interface in `[Feature]/Interfaces/I[Feature]Service.cs`
- Implementation in `[Feature]/Services/[Feature]Service.cs`
- Inject `ILogger<T>` + `IApplicationDbContext`
- Async-first, accept `CancellationToken ct = default`
- Wrap in try-catch, log with `LogEventId`, return `IResult<T>`
- Registered as **Scoped**

### DTOs and Mapping

- DTOs in `[Feature]/Dtos/[Entity]Dto.cs`
- Manual mapping via extension methods in `[Feature]/Mappings/[Entity]Extensions.cs`
- Method naming: `To[DtoName]s()` (e.g., `ToWeatherForecastDtos()`)
- No AutoMapper — keep mappings explicit

### Pagination

Rule: `docs/standards.md#paginate-every-list-endpoint`. `PaginatedList<T>` carries `Items`, `Page`, `PageSize`, `Total` and computed `HasNextPage`.

### Entity Base Classes

- `BaseEntity`: `Guid Id` (auto-initialized)
- `BaseAuditableEntity` : `BaseEntity` + `Created`, `CreatedBy`, `LastModified`, `LastModifiedBy` (auto-populated by `AuditableEntityInterceptor`)

### Structured Logging

Define `EventId` constants in `Domain/Constants/LogEventId.cs`, grouped by feature with `#region`. Pass to both `ILogger` and `Results` factory.

## Testing

- **Framework**: xUnit v3 (`[Fact]`, `[Theory]`)
- **Mocking**: NSubstitute (`Substitute.For<T>()`)
- **Assertions**: FluentAssertions (`.Should().`)
- **SUT pattern**: `_sut` field for system under test
- **Arrange-Act-Assert** with section comments
- **Integration tests**: Testcontainers (PostgreSQL), `TestBase` base class, `IAsyncLifetime` for setup/teardown
- **CancellationToken**: Use `TestContext.Current.CancellationToken` in tests

## EF Core

- Abstract via `IApplicationDbContext` interface
- Entity configs in `Persistence/Configurations/[Entity]Configuration.cs` using `IEntityTypeConfiguration<T>`
- Migrations in separate `Migrations` project
- snake_case naming convention applied globally
- Query splitting: `SingleQuery` mode

## Angular (Client)

- NgModule-based (components use `standalone: false`)
- `provideHttpClient(withInterceptorsFromDi())` for API calls
- Proxy dev requests to .NET backend via `proxy.conf.js`
- Build output: `../NetCoreAngularApp.Template.Api/wwwroot`
- TypeScript interfaces mirror backend DTOs
- MSBuild intermediate output is redirected to `{repo_root}/obj/NetCoreAngularApp.Template.Client/` via `BaseIntermediateOutputPath` in the `.esproj` file. This prevents the Angular TypeScript compiler from encountering MSBuild artifacts (`obj/Debug`) during directory traversal, which would crash with a fatal `TS500 ENOENT` error. Do not remove this setting.

## Version Sync Points

Some versions live in multiple places and must be bumped together. When changing one of these, update **all** the listed locations in the same commit:

| Concern | Locations |
|---|---|
| **EF Core runtime ↔ tooling** | `Directory.Packages.props` (`Microsoft.EntityFrameworkCore`, `Microsoft.EntityFrameworkCore.Tools`) **and** `.config/dotnet-tools.json` (`dotnet-ef` `version`), **and** `docs/tech-stack.md` (Backend table) |
| **Node.js** | `.github/workflows/build.yml` (`node-version`), `src/NetCoreAngularApp.Template.Api/Dockerfile` (`setup_<X>.x`), `docs/tech-stack.md` (Frontend table), `docs/devops-and-infrastructure.md` (Dockerfile stage table and `package-lock.json` note), this file (Quick Reference "SDK", Checks `npmci` row, Symptoms) |
| **.NET SDK / target framework** | `global.json`, `Directory.Build.props` (`<TargetFramework>`), `src/NetCoreAngularApp.Template.Api/Dockerfile` (`dotnet/aspnet:<X.Y>`, `dotnet/sdk:<X.Y>`), `.github/workflows/build.yml` (`DOTNET_VERSION`) |
| **.NET Aspire** | All `Aspire.Hosting.*` entries in `Directory.Packages.props` **and** the `Aspire.AppHost.Sdk` version in `src/NetCoreAngularApp.Template.AppHost/NetCoreAngularApp.Template.AppHost.csproj` must be the same version, **and** `docs/tech-stack.md` (Aspire table) |

## Documentation Maintenance

**Keep documentation in sync with code changes.** When making changes that affect architecture, patterns, conventions, project structure, tech stack, or infrastructure:

1. Update the relevant `docs/*.md` file(s) to reflect the change.
2. Update this file if the change affects conventions, commands, patterns, or quick-reference information.
3. If a change introduces a new area not covered by existing docs, create a new `docs/<topic>.md` file and add it to the references below.

Documentation should stay concise and accurate — remove outdated information rather than letting it accumulate.

## References

Detailed documentation lives in the `docs/` folder:

- [`docs/standards.md`](docs/standards.md) — Design rules, one per heading, and the list of checks still to build
- [`docs/project-structure.md`](docs/project-structure.md) — Solution layout, project reference graph, configuration files, Docker Compose services
- [`docs/architecture.md`](docs/architecture.md) — Clean Architecture layers, design patterns, data flow, error handling strategy, frontend-backend integration
- [`docs/tech-stack.md`](docs/tech-stack.md) — Complete technology inventory with versions (backend, frontend, database, Azure, observability, testing, CI/CD)
- [`docs/domain-and-features.md`](docs/domain-and-features.md) — Entity model, API endpoints, application services, Angular components, database schema and seed data, cross-cutting concerns
- [`docs/devops-and-infrastructure.md`](docs/devops-and-infrastructure.md) — CI/CD pipelines, Docker multi-stage build, Azure Bicep infrastructure, Aspire orchestration, health checks, code quality gates