# Technology Stack

## Backend

| Technology | Version | Purpose |
|-----------|---------|---------|
| .NET | 10.0 (SDK 10.0.100) | Runtime and SDK |
| ASP.NET Core | 10.0 | Web API framework |
| C# | 13 | Programming language |
| Entity Framework Core | 10.0.8 | ORM / data access |
| dotnet-ef | 10.0.8 | EF Core CLI, pinned in `.config/dotnet-tools.json` at the runtime version (`dotnet tool restore`) |
| dotnet-stryker | 5.2.0 | Stryker.NET mutation testing, pinned in `.config/dotnet-tools.json`; run by `scripts/factory/mutation-step.ts` (factory review), outside the umbrella |
| Npgsql | 10.0.1 | PostgreSQL EF Core provider |
| EFCore.NamingConventions | 10.0.1 | Snake_case database naming |

## Frontend

| Technology | Version | Purpose |
|-----------|---------|---------|
| Angular | 21.2.27 | SPA framework |
| Angular CLI | 21.2.32 | Build tooling |
| TypeScript | 5.9.3 | Language |
| RxJS | 7.8.2 | Reactive programming |
| Zone.js | 0.15.1 | Change detection |
| Node.js | 24.x | Runtime (build and dev server) |

## Database

| Technology | Version | Purpose |
|-----------|---------|---------|
| PostgreSQL | 17 | Primary database |
| EF Core Migrations | - | Schema versioning |

## Cloud & Azure

| Technology | Version | Purpose |
|-----------|---------|---------|
| Azure App Service | - | Application hosting |
| Azure PostgreSQL Flexible Server | - | Managed database |
| Azure Key Vault | - | Secrets management |
| Azure Application Insights | - | APM and telemetry |
| Azure Log Analytics | - | Centralized logging |
| Azure Bicep | - | Infrastructure as Code |
| Azure Developer CLI (azd) | - | Deployment orchestration |
| Azure.Identity | 1.20.0 | Managed identity auth |
| Azure.Extensions.AspNetCore.Configuration.Secrets | 1.5.0 | Key Vault config provider |

## Observability

| Technology | Version | Purpose |
|-----------|---------|---------|
| OpenTelemetry (OTLP) | 1.15.2 | Distributed tracing and metrics |
| OpenTelemetry ASP.NET Core instrumentation | 1.15.1 | HTTP request tracing |
| OpenTelemetry HTTP instrumentation | 1.15.0 | Outbound HTTP tracing |
| OpenTelemetry Runtime instrumentation | 1.15.0 | Runtime metrics |
| Azure Monitor OpenTelemetry | 1.4.0 | Azure Monitor exporter (Application Insights) |

## Orchestration

| Technology | Version | Purpose |
|-----------|---------|---------|
| .NET Aspire | 13.6.5 | Local dev orchestration |
| Aspire.Hosting.PostgreSQL | 13.6.5 | DB provisioning |
| Aspire.Hosting.JavaScript | 13.6.5 | Angular dev server management |
| Aspire.Hosting.Azure.ApplicationInsights | 13.6.5 | Telemetry provisioning |

## Resilience & Service Discovery

| Technology | Version | Purpose |
|-----------|---------|---------|
| Microsoft.Extensions.Http.Resilience | 10.4.0 | HTTP resilience policies |
| Microsoft.Extensions.ServiceDiscovery | 10.4.0 | Service discovery |

## Testing (Backend)

| Technology | Version | Purpose |
|-----------|---------|---------|
| xUnit | 3.2.2 | Test framework |
| xunit.runner.visualstudio | 3.1.5 | Test runner |
| NSubstitute | 5.3.0 | Mocking |
| NetArchTest.Rules | 1.3.2 | Architecture tests (layer direction, no ASP.NET Core in Domain or Application) |
| FluentAssertions | 8.9.0 | Assertion library |
| Microsoft.NET.Test.Sdk | 18.4.0 | Test SDK |
| coverlet.collector | 8.0.1 | Code coverage |
| Testcontainers | 4.17.0 | Docker-based integration tests |
| Microsoft.AspNetCore.Mvc.Testing | 10.0.8 | WebApplicationFactory |

## Testing (Frontend)

| Technology | Version | Purpose |
|-----------|---------|---------|
| Karma | 6.4.x | Test runner |
| Jasmine | 5.1.x | Test framework |
| karma-chrome-launcher | 3.2.x | Browser launcher |
| karma-coverage | 2.2.x | Coverage reporting |
| ESLint + angular-eslint | 9.x / 21.x | Linting (`eslint.config.js`, flat config) |
| Prettier | 3.x | Formatting (`.prettierrc.json`) |

## Code Quality

| Technology | Version | Purpose |
|-----------|---------|---------|
| SonarAnalyzer.CSharp | 10.23.0 | Static analysis (.NET) |
| SonarCloud | - | Continuous code quality |
| Snyk | - | Dependency vulnerability scanning |
| gitleaks | 8.30.1 | Secret scanning (`scripts/check-secrets.sh`; binary on PATH or the pinned Docker image) |
| CodeQL | - | Security vulnerability scanning |

## Containerization

| Technology | Version | Purpose |
|-----------|---------|---------|
| Docker | - | Container runtime |
| Docker Compose | - | Multi-container orchestration |
| Multi-stage Dockerfile | - | Optimized image builds |

## CI/CD

| Technology | Purpose |
|-----------|---------|
| GitHub Actions | CI/CD pipeline |
| `build.yml` | `scripts/check.sh` (every check, the required PR check), SonarCloud, Snyk |
| `azure-dev.yml` | Azure deployment with azd |
| `codeql.yml` | CodeQL security analysis |
| `jekyll-gh-pages.yml` | Documentation site |

## Development Tools

| Technology | Purpose |
|-----------|---------|
| Dev Containers | Reproducible dev environments |
| EditorConfig | Consistent code formatting |
| SonarLint | IDE-level code analysis |
| VS Code extensions | Azure, Bicep, Docker tooling |

## Package Management

- **NuGet**: Centralized version management via `Directory.Packages.props`
- **npm**: Angular dependencies via `package.json` / `package-lock.json`; install scripts only through the `lavamoat.allowScripts` list in `package.json` (`@lavamoat/allow-scripts` 5.1.1, pinned)

## Authentication

The template includes a minimal identity abstraction (`IUser` / `CurrentUser`) but does not ship with a full authentication implementation (no Identity, JWT, or OAuth configured). This is intentional -- the template provides the extension point for teams to plug in their preferred auth mechanism.

## Version Sync Points

These versions live in several places. A bump updates **all** listed locations in the same commit:

| Concern | Locations |
|---|---|
| **EF Core runtime ↔ tooling** | `Directory.Packages.props` (`Microsoft.EntityFrameworkCore`, `Microsoft.EntityFrameworkCore.Tools`) **and** `.config/dotnet-tools.json` (`dotnet-ef` `version`), **and** this file (Backend table) |
| **Node.js** | `.github/workflows/build.yml`, `claude.yml` and every `factory-*.yml` (`factory-agent-step`, `-decompose`, `-explore`, `-implement`, `-queue`, `-retro`, `-review`, `-sweep`) and `.github/actions/agent-step/action.yml` (`node-version`), `src/NetCoreAngularApp.Template.Api/Dockerfile` (`setup_<X>.x`), `scripts/factory/local-agent.sh` (image `node:<X>-bookworm`), this file (Frontend table), `docs/devops-and-infrastructure.md` (Dockerfile stage table and `package-lock.json` note), `AGENTS.md` (intro "Node 24", Checks `npmci` set-up, Symptoms) |
| **.NET SDK / target framework** | `global.json`, `Directory.Build.props` (`<TargetFramework>`), `src/NetCoreAngularApp.Template.Api/Dockerfile` (`dotnet/aspnet:<X.Y>`, `dotnet/sdk:<X.Y>`), `.github/workflows/build.yml` (`DOTNET_VERSION`) |
| **.NET Aspire** | All `Aspire.Hosting.*` entries in `Directory.Packages.props` **and** the `Aspire.AppHost.Sdk` version in `src/NetCoreAngularApp.Template.AppHost/NetCoreAngularApp.Template.AppHost.csproj` must be the same version, **and** this file (Aspire table) |
