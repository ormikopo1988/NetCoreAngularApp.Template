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
- **ServiceDefaults**: Aspire host defaults (OpenTelemetry, health checks `/health` `/alive`, resilience). Consumed by Api and AppHost.
- **Api**: Controllers, global exception handler, DI composition root. References all layers.
- **Client**: Angular SPA. Builds to `Api/wwwroot/`.

Dependency rule: `docs/standards.md#layer-direction`, checked by `arch` (Checks).

## Other Commands

The checks (build, tests, format, lint) are in **Checks** below.

```bash
# Run a single test by name
dotnet test tests/NetCoreAngularApp.Template.Api.Tests.Unit --filter "FullyQualifiedName~GetAll_ShouldReturnForecasts_WhenCalled"
node --test --test-name-pattern="loop cap" scripts/factory/decisions.test.ts

# Mutation on the diff (outside the umbrella; the factory review posts its survivors): Stryker.NET through the
# unit-test projects the change touches, against main; prints survivors and files it could not mutate
dotnet tool restore && node scripts/factory/mutation-step.ts main /tmp/mutation

# Run the app locally — Aspire (recommended; orchestrates API + Client + PostgreSQL + AppInsights); ports, checks, failures: docs/running.md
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

# Factory: run a task's agent step locally in Docker (copy of HEAD, no remote, model token only)
gh run download <run id> -n agent-inputs -D /tmp/inputs
CLAUDE_CODE_OAUTH_TOKEN=... scripts/factory/local-agent.sh implement /tmp/inputs [--prompt my-prompt.md]

# EF Core migrations (from repo root)
dotnet tool restore   # dotnet-ef pinned in .config/dotnet-tools.json
dotnet ef migrations add <Name> --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api
dotnet ef database update --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api
```

## Checks (run before you push)

Run them all with `scripts/check.sh` (Bash: Linux or Git Bash) from a committed tree. It runs every id below except `npmci` (set-up, run it yourself first), in this order, runs past failures, and prints only failures, each with a `run:` or fix line; full logs go to a temp folder. `scripts/check.sh --list` prints the ids; `scripts/check.sh format eslint` runs only those; `--quick` skips `test-int`, `ngtest` and `ngbuild`. Exit 0 = all passed, 1 = a check failed, 2 = bad usage. `clean` fails on any uncommitted change, so commit before the full run.

CI (`.github/workflows/build.yml`) runs `npm ci` and then `scripts/check.sh` (every id, same order) on every PR to `main`, with no path filter; its job `Build code, run tests and analyze codebase` is the status check to require in the branch ruleset (the owner adds it to ruleset 8843559: spec §7 step 9). To run one by hand, run from the repository root unless the command says `cd`, and set `GITHUB_ACTIONS=true` for the Release build so it matches CI (see Symptoms; `scripts/check.sh` does this).

Durations: laptop (Windows 11, Git Bash, Docker) in a fresh clone, 2026-12-07; cold = first run, warm = second. CI = PR #51's Build run on `ubuntu-latest`, npm cache warm; `-` = not yet timed.

| # | Id | Command | Cold / warm / CI |
| --- | --- | --- | --- |
| 1 | `npmci` | `cd src/NetCoreAngularApp.Template.Client && npm ci --ignore-scripts --no-audit --no-fund && npx --no-install allow-scripts run` (npm 11; under npm 10 use `npx -y npm@11 ci ...`); `allow-scripts run` runs only allowed install scripts and fails on an unlisted one | 160 s / 160 s / 11 s |
| 2 | `restore` | `dotnet restore ./NetCoreAngularApp.Template.sln` | 5 s / 3 s / 86 s ¹ |
| 3 | `build` | `dotnet build ./NetCoreAngularApp.Template.sln -c Release --no-restore` | 144 s / 11 s / ¹ |
| 4 | `test-unit` | `dotnet test tests/NetCoreAngularApp.Template.{Domain,Application,Api}.Tests.Unit -c Release --no-restore --no-build` (one call per project) | 13 s / 10 s / ¹ |
| 5 | `test-int` | `dotnet test tests/NetCoreAngularApp.Template.Application.Tests.Integration -c Release --no-restore --no-build` (Docker; `postgres:17` already pulled) | 13 s / 10 s / ¹ |
| 6 | `format` | `dotnet format ./NetCoreAngularApp.Template.sln --verify-no-changes --no-restore` | 27 s / 21 s / 15 s |
| 7 | `allow-scripts` | `cd src/NetCoreAngularApp.Template.Client && npx --no-install allow-scripts check`: every installed npm package with an install script is on `lavamoat.allowScripts` in `package.json` (`false` denied, `true` allowed); on a failure `allow-scripts list` names it | 2 s / 2 s / - |
| 8 | `prettier` | `cd src/NetCoreAngularApp.Template.Client && npm run format:check` | 5 s / 1 s / <1 s |
| 9 | `eslint` | `cd src/NetCoreAngularApp.Template.Client && npm run lint` | 31 s / 3 s / 1 s |
| 10 | `ngtest` | `cd src/NetCoreAngularApp.Template.Client && npm run test:ci` (needs Chrome) | 82 s / 10 s / 20 s |
| 11 | `ngbuild` | `mkdir -p src/NetCoreAngularApp.Template.Api/wwwroot && cd src/NetCoreAngularApp.Template.Client && npm run build` | 17 s / 8 s / 4 s |
| 12 | `filesize` | `scripts/check-file-size.sh`: tracked and untracked (not ignored) files over 5000 tokens (bytes/4) fail; exempt lock files, `*.Designer.cs`, `*ModelSnapshot.cs`, the dashboard bicep, `docs/factory/*.md` | <1 s / <1 s / - |
| 13 | `unit-tests` | `scripts/check-unit-tests.sh`: each `Application/<Feature>/` folder and each `Domain/Entities/<Entity>` has a `*Tests.cs` under the matching test folder ([`docs/standards.md#every-unit-has-tests`](docs/standards.md#every-unit-has-tests)); a failure prints a first test | <1 s / <1 s / - |
| 14 | `skills` | `scripts/check-skills.sh`: every file under `.claude/skills/` matches its SHA-256 in `.claude/skills/SHA256SUMS` (carriage returns removed); a new, changed or deleted skill file fails; `--pin` rewrites the pins (a human, after reading the diff) | <1 s / <1 s / - |
| 15 | `arch` | `dotnet test tests/NetCoreAngularApp.Template.Architecture.Tests -c Release --no-restore --no-build` (NetArchTest) | - / 2 s ³ / ¹ |
| 16 | `ef-pending` | `dotnet tool restore && dotnet tool run dotnet-ef migrations has-pending-model-changes -p src/NetCoreAngularApp.Template.Migrations -s src/NetCoreAngularApp.Template.Api` (pinned `dotnet-ef`, never a global one) | 10 s ³ / 6 s / - |
| 17 | `secrets` | `scripts/check-secrets.sh`: gitleaks over the commits since the merge base with `main`, plus staged and unstaged changes (not untracked files); `gitleaks` from PATH (v8.19+), else Docker image `zricethezav/gitleaks:v8.30.1` (pinned, see `docs/tech-stack.md`); `--all` scans full history | 8 s ² / 8 s / - |
| 18 | `factory` | `src/NetCoreAngularApp.Template.Client/node_modules/.bin/tsc -p scripts/factory && node --test "scripts/factory/*.test.ts"`: type check and tests of the factory decision seam (TypeScript run directly by Node 24; needs `npmci` for `tsc`) | <1 s / <1 s / - |
| 19 | `clean` | `git status --porcelain` prints nothing | 1 s / 1 s / <1 s |

¹ Before #24, CI ran restore, build and backend tests as one step: 86 s together. Whole list warm, without `npmci`: about 80 s laptop, 2 min CI (plus Snyk, about 20 s, and SonarCloud when their tokens are set). `npm ci` deletes `node_modules`, so skip it when `package-lock.json` is unchanged; the build runs `npm install --no-save --ignore-scripts`, then `allow-scripts run` (only the allowed install scripts), when `node_modules` is missing or `package.json` changed.

² Gitleaks image already pulled, 2026-12-08. Accepted findings go in `.gitleaksignore` by fingerprint (protected: a human adds them).

³ 2026-12-08; `check.sh` adds `-c Release`, and `--no-build` after `build`.

**Pre-commit hook.** `.githooks/pre-commit` runs `dotnet format whitespace` on staged `.cs` files, Prettier on staged client files and `scripts/check-file-size.sh` on all staged files (about 2 s) and refuses the commit on a failure, printing the fix command. `dotnet restore` (or any build that restores) installs it by setting `core.hooksPath=.githooks`, except when `GITHUB_ACTIONS` is set. Check it is active: `git rev-parse --git-path hooks` prints `.githooks`. It checks the working-tree copy of each staged file; the full `format` check also covers analyzer style rules the hook skips.

## Documents to leave alone

**Protected paths** (spec §6 item 8): `.github/**`, `.githooks/**`, `scripts/check*.sh`, `scripts/ratchets/**`, `Directory.Build.targets`, `.gitleaksignore`, `docs/factory/**`, `scripts/factory/**` (the factory's own decisions), `.claude/skills/**` (agent skills and their pins). A factory run never changes these, whatever the issue says; its push is refused. If a task needs one changed, stop and hand it to a human.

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
| `npmci` or `allow-scripts`: `dependencies without configuration` / `allowlist needs update` | A new or bumped npm package has an install script that `lavamoat.allowScripts` in `package.json` does not list. Fails only in CI: a platform-specific package (optional dependency) that your OS does not install | `cd src/NetCoreAngularApp.Template.Client && npx allow-scripts auto` (adds it as `false`; for a CI-only package add `"<path>": false` by hand, the path from the CI log); allow (`true`, with `#version`) only a script the app needs. Never drop `--ignore-scripts` or the client `.npmrc` |
| `unit-tests`: `has no tests` | A new Application feature folder or Domain entity has no `*Tests.cs` file in its test folder | Add the first test the failure prints ([`docs/standards.md#every-unit-has-tests`](docs/standards.md#every-unit-has-tests)) |
| `skills`: `is not pinned` / `does not match its pin` / `is pinned ... but missing` | A file under `.claude/skills/` changed without a new pin | Undo the change; a deliberate skill change is a human's: read the diff, `scripts/check-skills.sh --pin`, commit `SHA256SUMS` with it |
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

Namespaces follow folders: `NetCoreAngularApp.Template.[Layer].[Feature].[Responsibility]`, e.g. `NetCoreAngularApp.Template.Application.WeatherForecasts.Services`.

## Key Patterns

DI composition, the auditing interceptor and EF configurations: `docs/architecture.md`.

- **Results**: `docs/standards.md#errors-travel-as-results`. Factories `Results.Ok()`, `NotFound()`, `ValidationFailed()`, `InternalServerError()`, `Unauthorized()`, `BadGateway()`, `Error()`; errors become RFC 7807 ProblemDetails with `traceId` and `eventId`.
- **Services**: interface `[Feature]/Interfaces/I[Feature]Service.cs`, implementation `[Feature]/Services/[Feature]Service.cs`, Scoped. Inject `ILogger<T>` and `IApplicationDbContext`; async, `CancellationToken ct = default`; try-catch, log with a `LogEventId`, return `IResult<T>`.
- **DTOs**: `[Feature]/Dtos/[Entity]Dto.cs`, mapped by hand in `[Feature]/Mappings/[Entity]Extensions.cs` with `To[DtoName]s()`; no mapping library.
- **Pagination**: `docs/standards.md#paginate-every-list-endpoint`; `PaginatedList<T>` (`Items`, `Page`, `PageSize`, `Total`, `HasNextPage`).
- **Logging**: `EventId` constants in `Domain/Constants/LogEventId.cs`, one `#region` per feature, passed to both `ILogger` and the `Results` factory.

## Testing

xUnit v3, NSubstitute, FluentAssertions. System under test in a `_sut` field; `// Arrange`, `// Act`, `// Assert` comments; `TestContext.Current.CancellationToken` for `ct`. Integration tests: Testcontainers PostgreSQL, `TestBase`, `IAsyncLifetime`.

## Angular (Client)

NgModule-based (`standalone: false`); TypeScript interfaces mirror backend DTOs. Keep `BaseIntermediateOutputPath` in the `.esproj`: it sends MSBuild output to `{repo_root}/obj/NetCoreAngularApp.Template.Client/`, outside the client folder, where the TypeScript compiler would crash on it (`TS500 ENOENT`).

## Version Sync Points

Bumping EF Core, Node, the .NET SDK or Aspire: update every location in [`docs/tech-stack.md#version-sync-points`](docs/tech-stack.md#version-sync-points) in the same commit.

## Documentation Maintenance

A change to architecture, patterns, conventions, structure, tech stack or infrastructure updates the matching `docs/*.md` (and this file, for conventions, commands or patterns) in the same change. A new area gets a new `docs/<topic>.md` listed below. Remove outdated lines rather than adding around them.

## References

- [`docs/standards.md`](docs/standards.md): design rules, one per heading; checks still to build
- [`docs/project-structure.md`](docs/project-structure.md): solution layout, project references, config files, Docker Compose services
- [`docs/architecture.md`](docs/architecture.md): layers, patterns, data flow, error handling, frontend-backend integration
- [`docs/tech-stack.md`](docs/tech-stack.md): technologies with versions; version sync points
- [`docs/domain-and-features.md`](docs/domain-and-features.md): entities, endpoints, services, Angular components, schema, seed data
- [`docs/devops-and-infrastructure.md`](docs/devops-and-infrastructure.md): CI/CD, Docker, Azure Bicep, Aspire, health checks, quality gates
- [`docs/factory-workflows.md`](docs/factory-workflows.md): the factory's workflows (review, implement, explore, sweep): jobs, labels, gates
- [`docs/running.md`](docs/running.md): start command, what comes up where, is-it-up checks, failures
- [`docs/adr/`](docs/adr/README.md): decision records, format and index
- [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md): `gh` commands for issues, labels, comments
- [`.claude/skills/`](.claude/skills/README.md): pinned agent skills (`tdd`, `implement`, `code-review`)
