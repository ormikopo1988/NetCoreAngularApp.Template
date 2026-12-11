# AGENTS.md

Full-stack .NET 10 + Angular 21 template, Clean Architecture. PostgreSQL 17, .NET Aspire orchestration, Azure deployment.

- **Solution** `NetCoreAngularApp.Template.sln`; SDK pinned in `global.json`; Node 24 (npm 11); package versions in `Directory.Packages.props`.
- **Strict build**: warnings are errors, all analyzers on (`Directory.Build.props`). Fix the code; `#pragma` and `NoWarn` stay out.
- **Clean tree**: build and tests leave `git status --porcelain` empty (CI enforces).
- **Standards**: [`docs/standards.md`](docs/standards.md), one rule per `##` heading. Read it before designing a change; cite rules by heading in reviews and commits; a rule you wanted and did not find goes on its **Checks to build** list.

## Architecture

```
Api (Presentation) → Infrastructure → Application → Domain
                   → Persistence    → Application → Domain
```

- **Domain**: entities, `IResult<T>`, `Error`, constants; no project dependencies.
- **Application**: services, DTOs, mappers, pagination.
- **Persistence**: EF Core DbContext, configurations, interceptors; snake_case names (EFCore.NamingConventions).
- **Infrastructure**: identity (`IUser`), telemetry.
- **ServiceDefaults**: Aspire defaults (OpenTelemetry, `/health` `/alive`, resilience) for Api and AppHost.
- **Api**: controllers, global exception handler, DI composition root.
- **Client**: Angular SPA, builds to `Api/wwwroot/`.

Dependency rule: `docs/standards.md#layer-direction`, checked by `arch`.

## Checks (run before you push)

`scripts/check.sh` (Bash: Linux or Git Bash) runs every check below, in order, past failures, and prints only failures, each with its fix line. `scripts/check.sh <id>...` runs some; `--quick` skips `test-int`, `ngtest`, `ngbuild`; `--list` prints the ids. Exit 0 passed, 1 a check failed, 2 bad usage. `clean` fails on any uncommitted change: commit first. Whole run warm: about 80 s on a laptop, 2 min in CI.

Set-up first, not run by `check.sh`: `npmci` = `cd src/NetCoreAngularApp.Template.Client && npm ci --ignore-scripts --no-audit --no-fund && npx --no-install allow-scripts run`. It deletes `node_modules`: skip it when `package-lock.json` is unchanged.

| Id | Checks |
| --- | --- |
| `restore`, `build` | Release build (`GITHUB_ACTIONS=true`, as CI) |
| `test-unit` | Domain, Application, Api unit tests |
| `test-int` | Application integration tests (Docker, Testcontainers) |
| `format` | `dotnet format --verify-no-changes` |
| `allow-scripts` | every npm install script is on `lavamoat.allowScripts` in the client `package.json` |
| `prettier`, `eslint` | client format and lint |
| `ngtest`, `ngbuild` | Angular tests (Chrome) and build |
| `filesize` | no file over 5000 tokens (bytes/4; exempt: lock files, EF generated files, the dashboard bicep, `docs/factory/*.md`) |
| `unit-tests` | each `Application/<Feature>/` and `Domain/Entities/<Entity>` has a `*Tests.cs` ([`docs/standards.md#every-unit-has-tests`](docs/standards.md#every-unit-has-tests)) |
| `skills` | `.claude/skills/` matches its SHA-256 pins |
| `arch` | layer rules (NetArchTest) |
| `ef-pending` | no model change without a migration (pinned `dotnet-ef`) |
| `secrets` | gitleaks on the branch's commits and uncommitted changes |
| `factory` | type check and tests of `scripts/factory/` |
| `clean` | `git status --porcelain` prints nothing |

CI (`.github/workflows/build.yml`) runs `npm ci` then `scripts/check.sh` on every PR to `main`; its job `Build code, run tests and analyze codebase` is a required status check.

**Pre-commit hook** (`.githooks/pre-commit`, about 2 s): `dotnet format whitespace` on staged `.cs`, Prettier on staged client files, `filesize` on staged files; it prints the fix on a refusal. `dotnet restore` installs it (`core.hooksPath=.githooks`) outside CI; `git rev-parse --git-path hooks` prints `.githooks` when active. The full `format` check also covers analyzer style rules the hook skips.

## Other commands

```bash
# One test by name
dotnet test tests/NetCoreAngularApp.Template.Api.Tests.Unit --filter "FullyQualifiedName~GetAll_ShouldReturnForecasts_WhenCalled"
node --test --test-name-pattern="loop cap" scripts/factory/decisions.test.ts

# Run the app: Aspire (API + Client + PostgreSQL + AppInsights; ports and failures: docs/running.md), or Docker Compose
dotnet run --project src/NetCoreAngularApp.Template.AppHost
docker compose up --build
# ... or the API alone, on a local PostgreSQL
docker run --name postgres -p 5432:5432 -e POSTGRES_PASSWORD=postgres -d postgres:17
dotnet run --project src/NetCoreAngularApp.Template.Api

# Fix formatting
dotnet format ./NetCoreAngularApp.Template.sln --no-restore
cd src/NetCoreAngularApp.Template.Client && npm run format

# EF Core migrations, from the repository root, with the pinned tool
dotnet tool restore
dotnet ef migrations add <Name> --project src/NetCoreAngularApp.Template.Migrations --startup-project src/NetCoreAngularApp.Template.Api

# Mutation on the diff against main (Stryker.NET; the factory review posts its survivors)
dotnet tool restore && node scripts/factory/mutation-step.ts main /tmp/mutation

# A factory task's agent step in local Docker (copy of HEAD, model token only)
gh run download <run id> -n agent-inputs -D /tmp/inputs
CLAUDE_CODE_OAUTH_TOKEN=... scripts/factory/local-agent.sh implement /tmp/inputs [--prompt my-prompt.md]
```

## Documents to leave alone

**Protected paths** (spec §6 item 8): `.github/**`, `.githooks/**`, `scripts/check*.sh`, `scripts/ratchets/**`, `Directory.Build.targets`, `.gitleaksignore`, `docs/factory/**`, `scripts/factory/**`, `.claude/skills/**`. A factory run's push touching one is refused; a task that needs one changed goes to a human.

Changed only when the issue names them:

| Path | Why |
| --- | --- |
| `docs/standards.md` | Rules are only added or sharpened, never weakened to make a change pass. Adding a **Checks to build** line is fine. |
| `src/NetCoreAngularApp.Template.Client/package-lock.json` | Changed on purpose only, by `npm install` under npm 11. |
| `src/NetCoreAngularApp.Template.Migrations/Migrations/*` | Generated by `dotnet ef`: add a new migration; existing ones, `*.Designer.cs` and the model snapshot stay as generated. |
| `infra/core/monitor/applicationinsights-dashboard.bicep` | Generated. |
| `LICENSE` | Legal text. |

## Symptoms

Gotchas `check.sh`'s fix lines do not name:

| Symptom | Cause and fix |
| --- | --- |
| `npm ci`: `EUSAGE`, `Missing: chokidar@4.0.3 from lock file` | npm 10 against an npm 11 lock: use Node 24 or `npx -y npm@11 ci ...`; leave the lock as is. |
| `package-lock.json` modified after a build | Another npm version rewrote it: `git checkout -- src/NetCoreAngularApp.Template.Client/package-lock.json`. |
| A local Release build changes `.cs` files | `DotnetFormatOnBuild` (`Directory.Build.targets`) formats outside GitHub Actions: build with `GITHUB_ACTIONS=true` or Debug. |
| `format` reports `WHITESPACE` on every line | LF line endings; C# wants CRLF: `dotnet format`. |
| `filesize` fails locally, passes in CI | `core.autocrlf` gives CRLF in the work tree (more bytes): keep files well under the limit. |
| `allow-scripts` fails only in CI | An optional platform package your OS skips: add `"<path from the CI log>": false` by hand. |
| Angular build: `TS500` `ENOENT` under `obj/Debug` | MSBuild output inside the client folder: keep `BaseIntermediateOutputPath` in the `.esproj`. |
| `dotnet ef` says it is older than the runtime | A global `dotnet-ef` ran: `dotnet tool restore`, then `dotnet tool run dotnet-ef`. |

## Coding conventions

C# style lives in `.editorconfig` (`format` and `build` enforce it). Naming the tools do not check:

- Private fields `_camelCase`; a `CancellationToken` parameter is always `ct`.
- DTOs `[Entity]Dto`; mapper extensions `[Entity]Extensions` with `To[DtoName]s()`, written by hand (no mapping library).
- API routes `api/kebab-case`; tables and columns snake_case (automatic).
- Tests: class `[ClassUnderTest]Tests`, method `Method_ShouldExpected_WhenCondition`.
- `LogEventId` constants PascalCase, one `#region` per feature in `Domain/Constants/LogEventId.cs`, passed to both `ILogger` and the `Results` factory.
- Namespaces follow folders: `NetCoreAngularApp.Template.[Layer].[Feature].[Responsibility]`.

## Key patterns

DI composition, the auditing interceptor and EF configurations: `docs/architecture.md`.

- **Results**: `docs/standards.md#errors-travel-as-results`. Factories `Results.Ok()`, `NotFound()`, `ValidationFailed()`, `InternalServerError()`, `Unauthorized()`, `BadGateway()`, `Error()`; errors become RFC 7807 ProblemDetails with `traceId` and `eventId`.
- **Services**: `[Feature]/Interfaces/I[Feature]Service.cs` and `[Feature]/Services/[Feature]Service.cs`, Scoped; inject `ILogger<T>` and `IApplicationDbContext`; async with `CancellationToken ct = default`; try-catch, log with a `LogEventId`, return `IResult<T>`.
- **DTOs**: `[Feature]/Dtos/`, mapped in `[Feature]/Mappings/`.
- **Pagination**: `docs/standards.md#paginate-every-list-endpoint`; `PaginatedList<T>` (`Items`, `Page`, `PageSize`, `Total`, `HasNextPage`).

## Testing

xUnit v3, NSubstitute, FluentAssertions. System under test in `_sut`; `// Arrange`, `// Act`, `// Assert`; `TestContext.Current.CancellationToken` for `ct`. Integration tests: Testcontainers PostgreSQL, `TestBase`, `IAsyncLifetime`.

## Angular (Client)

NgModule-based (`standalone: false`); TypeScript interfaces mirror the backend DTOs.

## Documentation maintenance

A change to architecture, patterns, conventions, structure, tech stack or infrastructure updates the matching `docs/*.md` (and this file, for conventions, commands or patterns) in the same change; a new area gets a new `docs/<topic>.md` listed below. Replace outdated lines rather than add around them. Bumping EF Core, Node, the .NET SDK or Aspire updates every place in [`docs/tech-stack.md#version-sync-points`](docs/tech-stack.md#version-sync-points) in one commit.

## References

- [`docs/standards.md`](docs/standards.md): design rules; checks still to build
- [`docs/project-structure.md`](docs/project-structure.md): solution layout, project references, config files, Compose services
- [`docs/architecture.md`](docs/architecture.md): layers, patterns, data flow, error handling, frontend-backend integration
- [`docs/tech-stack.md`](docs/tech-stack.md): technologies, versions, version sync points
- [`docs/domain-and-features.md`](docs/domain-and-features.md): entities, endpoints, services, Angular components, schema, seed data
- [`docs/devops-and-infrastructure.md`](docs/devops-and-infrastructure.md): CI/CD, Docker, Azure Bicep, Aspire, health checks, quality gates
- [`docs/factory-workflows.md`](docs/factory-workflows.md), [`docs/factory-retro.md`](docs/factory-retro.md): factory workflows (review, implement, explore, decompose, queue, sweep, retro): jobs, labels, gates
- [`docs/running.md`](docs/running.md): start command, what comes up where, is-it-up checks, failures
- [`docs/adr/`](docs/adr/README.md): decision records
- [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md): `gh` commands for issues, labels, comments
- [`GLOSSARY.md`](GLOSSARY.md): terms of the factory's issue flow
- [`.claude/skills/`](.claude/skills/README.md): pinned agent skills (`tdd`, `implement`, `code-review`)
