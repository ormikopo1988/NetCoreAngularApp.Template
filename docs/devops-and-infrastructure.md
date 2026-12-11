# DevOps and Infrastructure

## CI/CD Pipelines (GitHub Actions)

### build.yml -- Continuous Integration

**Trigger**: Every pull request to `main` (no `paths-ignore`: the job is a required status check, and a workflow skipped by path filters never reports it, so the PR could not merge); also called by `azure-dev.yml`
**Runner**: `ubuntu-latest`
**Required check**: the job name `Build code, run tests and analyze codebase` is the status check for the branch ruleset to require, with `require_last_push_approval` (owner, admin: ruleset 8843559, spec §7 step 9)

**Steps**:
1. Setup Java 17 (SonarCloud scanner) and .NET 10.x SDK
2. Checkout repository (full history: the secret scan diffs against `origin/main`)
3. Cache SonarCloud packages and scanner, and NuGet packages
4. Install Node and run `npm ci` for the client (the `npmci` set-up step)
5. Begin SonarCloud analysis (when `SONAR_TOKEN` is set)
6. Run `scripts/check.sh`: every check id in AGENTS.md (Checks), from `restore` to `clean`; failures only, each with a fix line
7. Collect backend test coverage and factory decision-seam coverage (`node --test` lcov over `scripts/factory`; the thin client `github.ts` and the CLIs `agent-step.ts`, `review-step.ts`, `implement-step.ts`, `explore-step.ts`, `mutation-step.ts`, their shared runner helpers `step.ts`, and `guard.ts` are excluded from coverage, proved by the live agent-step, review, implement and explore runs), then end SonarCloud analysis, with its quality gate (when `SONAR_TOKEN` is set)
8. Run Snyk vulnerability scan (when `SNYK_TOKEN` is set; also after a failed check, so one run reports every failure)
9. Optionally publish build artifacts:
    - Website zip (published .NET app)
    - EF Core migrations bundle (`dotnet tool restore` installs `dotnet-ef` from `.config/dotnet-tools.json`)

> **Note — Angular build and MSBuild artifacts**: `dotnet build` processes the `.esproj` project and writes MSBuild intermediate files to `obj/` by default. The Angular TypeScript compiler crashes with a fatal `TS500 ENOENT` if it encounters those files during directory traversal. To prevent this, `BaseIntermediateOutputPath` is set in `NetCoreAngularApp.Template.Client.esproj` to redirect MSBuild output to `{repo_root}/obj/NetCoreAngularApp.Template.Client/`, keeping the Angular source tree clean regardless of dotnet build ordering.

> **Note — `package-lock.json` and the `.esproj`**: the JavaScript SDK's own `RunNpmInstall` target runs a plain `npm install` on build, which rewrites `package-lock.json` when the local npm version differs from the one that wrote it (npm 10 and npm 11 disagree on optional peer entries). The `.esproj` sets `ShouldRunNpmInstall=false` and runs `npm install --no-save` instead, so `dotnet build` never writes the lock. Change the lock deliberately with `npm install` under Node 24 (npm 11); CI verifies it with `npm ci`.

> **Note — npm install scripts**: npm never runs them (client `.npmrc` `ignore-scripts=true`, so `prestart` lives in `start`). Every install (CI, the factory, `npmci`, the `.esproj`) is followed by `npx allow-scripts run` (`@lavamoat/allow-scripts`), which runs only scripts set `true` under `lavamoat.allowScripts` in `package.json` and fails on an unlisted one. All are `false` today (CI always installed without them). Check `allow-scripts` fails on an install script not on the list; `npx allow-scripts auto` adds it as `false`. Allowed entries keep their `#version`.

> **Note — line endings**: `.gitattributes` stores text as LF and checks out `*.cs` as CRLF (as `.editorconfig` requires), so `dotnet format --verify-no-changes` passes on any OS and `core.autocrlf` setting. Prettier uses `endOfLine: auto` for the same reason.

### azure-dev.yml -- Continuous Deployment

**Trigger**: Manual workflow dispatch only (push-to-`main` trigger disabled until Azure deploys are needed again)
**Runner**: `ubuntu-latest`

**Steps**:
1. Setup .NET SDK and Azure CLI
2. Login to Azure via OpenID Connect (federated credentials)
3. Provision infrastructure with `azd provision`
4. Deploy application with `azd deploy`

**Required Secrets**:
- `AZURE_CLIENT_ID`
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`
- `AZURE_CREDENTIALS`
- `AZURE_ENV_NAME`
- `AZURE_LOCATION`

### codeql.yml -- Security Scanning

**Trigger**: every pull request to `main` (no path filter: ruleset 8843559's code-scanning rule needs CodeQL results to merge, doc-only PRs included), pushes to `main` except ones changing only `.gitignore`, `.dockerignore`, `LICENSE` or `README.md`, and weekly (Monday 00:00 UTC)
**Purpose**: CodeQL analysis for C# code to detect security vulnerabilities

### factory-*.yml -- Software factory

The factory's workflows (agent-step test, review, implement, explore, decompose, queue, sweep): [`docs/factory-workflows.md`](factory-workflows.md); retro: [`docs/factory-retro.md`](factory-retro.md).

### jekyll-gh-pages.yml -- Documentation

**Purpose**: Builds and deploys Jekyll documentation to GitHub Pages

## Docker

### Dockerfile (Multi-Stage Build)

**Location**: `src/NetCoreAngularApp.Template.Api/Dockerfile`

| Stage | Base Image | Purpose |
|-------|-----------|---------|
| `base` | `dotnet/aspnet:10.0` | Runtime base |
| `with-node` | `dotnet/sdk:10.0` | SDK + Node.js 24.x + Angular CLI |
| `build` | `with-node` | Restore, build, Angular compile |
| `publish` | `build` | `dotnet publish` release output |
| `final` | `base` | Production image |

### Docker Compose

**Services**:

| Service | Image | Ports | Purpose |
|---------|-------|-------|---------|
| `netcoreangularapp.template.api` | Built from Dockerfile | 5000 (HTTP), 5001 (HTTPS) | Application |
| `postgres` | `postgres:17` | 5432 | Application database |
| `sonarqube` | `sonarqube:community` | 9000 | Code quality portal |
| `sonarqube.db` | `postgres:17` | - | SonarQube database |

**Networks**:
- `ipv4` -- default, IPv4 only
- `dual` -- IPv4 + IPv6 support

**Volumes**:
- `.containers/db/` -- PostgreSQL init scripts
- `.containers/db_data/` -- PostgreSQL data persistence
- SonarQube volumes (data, extensions, logs, temp)
- ASP.NET HTTPS certificates (`~/.aspnet/https/`)

## Azure Infrastructure (Bicep)

### Resource Architecture

```
Subscription Scope (main.bicep)
└── Resource Group
    ├── Azure App Service Plan
    │   └── Azure App Service (API + Angular SPA)
    ├── Azure PostgreSQL Flexible Server
    │   └── Database: NetCoreAngularAppTemplateDb
    ├── Azure Key Vault
    │   └── Secrets (connection strings, etc.)
    ├── Azure Application Insights
    │   └── Dashboard
    └── Azure Log Analytics Workspace
```

### Bicep File Map

| File | Scope | Purpose |
|------|-------|---------|
| `infra/main.bicep` | Subscription | Root template, resource group creation |
| `infra/main.parameters.json` | - | Parameter values |
| `infra/core/host/appserviceplan.bicep` | Resource Group | App Service Plan definition |
| `infra/core/host/appservice.bicep` | Resource Group | App Service definition |
| `infra/core/host/appservice-appsettings.bicep` | Resource Group | App settings configuration |
| `infra/core/database/postgresql/flexibleserver.bicep` | Resource Group | PostgreSQL Flexible Server |
| `infra/core/security/keyvault.bicep` | Resource Group | Key Vault resource |
| `infra/core/security/keyvault-access.bicep` | Resource Group | Access policies |
| `infra/core/security/keyvault-secret.bicep` | Resource Group | Secret definitions |
| `infra/core/monitor/loganalytics.bicep` | Resource Group | Log Analytics workspace |
| `infra/core/monitor/applicationinsights.bicep` | Resource Group | Application Insights |
| `infra/core/monitor/applicationinsights-dashboard.bicep` | Resource Group | Portal dashboard |
| `infra/core/monitor/monitoring.bicep` | Resource Group | Monitoring orchestration |
| `infra/services/api.bicep` | Resource Group | API-specific infra |

### Azure Developer CLI (azd)

**Configuration** (`azure.yaml`):
```yaml
name: net-core-angular-app-azd
services:
  api:
    language: csharp
    project: ./src/NetCoreAngularApp.Template.Api
    host: appservice
```

## Development Environment

### Dev Container (`.devcontainer/devcontainer.json`)

- **Base**: `mcr.microsoft.com/devcontainers/python:3.10-bullseye`
- **Features**: Docker-in-Docker, Azure Developer CLI
- **VS Code Extensions**: GitHub Actions, Azure tools, Bicep, Docker
- **Minimum RAM**: 8 GB

### .NET Aspire (Local Orchestration)

The `AppHost` project orchestrates local development:
- Provisions a PostgreSQL container
- Configures Application Insights (optional)
- Starts the API and Angular dev server
- Provides a dashboard for service health and traces

### Health Checks

| Endpoint | Purpose |
|----------|---------|
| `/health` | Full readiness check (includes PostgreSQL connectivity) |
| `/alive` | Liveness probe (app is running) |

Both endpoints are mapped only when `app.Environment.IsDevelopment()` (`src/NetCoreAngularApp.Template.ServiceDefaults/Extensions.cs`), so a deployed Azure environment does not expose them.

## Code Quality Gates

| Tool | Integration | Purpose |
|------|-------------|---------|
| SonarCloud | GitHub Actions (build.yml) | Continuous code quality and coverage |
| SonarQube | Docker Compose (local) | Local code quality analysis |
| SonarAnalyzer | Build-time (NuGet) | In-IDE static analysis |
| Snyk | GitHub Actions (build.yml) | Dependency vulnerability scanning |
| CodeQL | GitHub Actions (codeql.yml) | Security vulnerability detection |
| EditorConfig | IDE | Code formatting consistency |
| `dotnet format` | `scripts/check.sh` (local and build.yml) | C# formatting check (`--verify-no-changes`) |
| Prettier | `scripts/check.sh` (local and build.yml) | Client formatting check (`npm run format:check`) |
| ESLint (angular-eslint) | `scripts/check.sh` (local and build.yml) | Client lint (`npm run lint`) |
| Warnings as Errors | Build (Directory.Build.props) | Strict compilation |
| `.githooks/pre-commit` | Local, on `git commit` (installed by `dotnet restore` outside GitHub Actions) | `dotnet format whitespace` on staged `.cs` files, Prettier on staged client files, file size on all staged files; about 2 s |
| `scripts/check.sh` | Local (Linux, Git Bash) and build.yml (the required PR check) | Runs restore, build, backend tests, `dotnet format`, Prettier, ESLint, Angular tests and build, npm install-script allowlist (`allow-scripts`), file size (`scripts/check-file-size.sh`), every unit has tests (`scripts/check-unit-tests.sh`), skill pins (`skills`), architecture tests (`arch`, layer direction and no ASP.NET Core in Domain or Application), EF model/migration agreement (`dotnet ef migrations has-pending-model-changes` via the pinned tool), gitleaks secret scan (`scripts/check-secrets.sh`), factory decision tests (`factory`: `tsc` type check and `node --test` over `scripts/factory`); failures only with a fix line, then a clean-tree check (`--list`, `--quick`, ids) |
