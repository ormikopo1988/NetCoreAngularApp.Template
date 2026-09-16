# Technology Stack

Exact versions live in the source of truth, not here: `global.json` (.NET SDK), `Directory.Packages.props` (NuGet), `src/NetCoreAngularApp.Template.Client/package.json` (npm).

## Backend

| Technology | Purpose |
|-----------|---------|
| .NET | Runtime and SDK |
| ASP.NET Core | Web API framework |
| C# | Programming language |
| Entity Framework Core | ORM / data access |
| Npgsql | PostgreSQL EF Core provider |
| EFCore.NamingConventions | Snake_case database naming |

## Frontend

| Technology | Purpose |
|-----------|---------|
| Angular | SPA framework |
| Angular CLI | Build tooling |
| TypeScript | Language |
| RxJS | Reactive programming |
| Zone.js | Change detection |
| Node.js | Runtime (build and dev server) |

## Database

| Technology | Purpose |
|-----------|---------|
| PostgreSQL | Primary database |
| EF Core Migrations | Schema versioning |

## Cloud & Azure

| Technology | Purpose |
|-----------|---------|
| Azure App Service | Application hosting |
| Azure PostgreSQL Flexible Server | Managed database |
| Azure Key Vault | Secrets management |
| Azure Application Insights | APM and telemetry |
| Azure Log Analytics | Centralized logging |
| Azure Bicep | Infrastructure as Code |
| Azure Developer CLI (azd) | Deployment orchestration |
| Azure.Identity | Managed identity auth |
| Azure.Extensions.AspNetCore.Configuration.Secrets | Key Vault config provider |

## Observability

| Technology | Purpose |
|-----------|---------|
| OpenTelemetry (OTLP) | Distributed tracing and metrics |
| OpenTelemetry ASP.NET Core instrumentation | HTTP request tracing |
| OpenTelemetry HTTP instrumentation | Outbound HTTP tracing |
| OpenTelemetry Runtime instrumentation | Runtime metrics |
| Azure Monitor OpenTelemetry | Azure Monitor exporter (Application Insights) |

## Orchestration

| Technology | Purpose |
|-----------|---------|
| .NET Aspire | Local dev orchestration |
| Aspire.Hosting.PostgreSQL | DB provisioning |
| Aspire.Hosting.JavaScript | Angular dev server management |
| Aspire.Hosting.Azure.ApplicationInsights | Telemetry provisioning |

## Resilience & Service Discovery

| Technology | Purpose |
|-----------|---------|
| Microsoft.Extensions.Http.Resilience | HTTP resilience policies |
| Microsoft.Extensions.ServiceDiscovery | Service discovery |

## Testing (Backend)

| Technology | Purpose |
|-----------|---------|
| xUnit | Test framework |
| xunit.runner.visualstudio | Test runner |
| NSubstitute | Mocking |
| AwesomeAssertions | Assertion library (new tests) |
| FluentAssertions | Assertion library (existing tests; commercial license, being replaced) |
| Microsoft.NET.Test.Sdk | Test SDK |
| coverlet.collector | Code coverage |
| Testcontainers | Docker-based integration tests |
| Microsoft.AspNetCore.Mvc.Testing | WebApplicationFactory |

## Testing (Frontend)

| Technology | Purpose |
|-----------|---------|
| Karma | Test runner |
| Jasmine | Test framework |
| karma-chrome-launcher | Browser launcher |
| karma-coverage | Coverage reporting |

## Code Quality

| Technology | Purpose |
|-----------|---------|
| SonarAnalyzer.CSharp | Static analysis (.NET) |
| SonarCloud | Continuous code quality |
| Snyk | Dependency vulnerability scanning |
| CodeQL | Security vulnerability scanning |
| dotnet format | .NET formatting check (`--verify-no-changes`, CI) |
| angular-eslint | Frontend lint incl. template accessibility rules (`npm run lint`, CI) |
| Prettier | Frontend formatting check (`npm run format:check`, CI) |

## Containerization

| Technology | Purpose |
|-----------|---------|
| Docker | Container runtime |
| Docker Compose | Multi-container orchestration |
| Multi-stage Dockerfile | Optimized image builds |

## CI/CD

| Technology | Purpose |
|-----------|---------|
| GitHub Actions | CI/CD pipeline |
| `build.yml` | Build, test, format/lint checks, SonarCloud, Snyk |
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
- **npm**: Angular dependencies via `package.json` / `package-lock.json`

## Authentication

The template includes a minimal identity abstraction (`IUser` / `CurrentUser`) but does not ship with a full authentication implementation (no Identity, JWT, or OAuth configured). This is intentional -- the template provides the extension point for teams to plug in their preferred auth mechanism.
