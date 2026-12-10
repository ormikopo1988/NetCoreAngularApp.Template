# Project Structure

## Solution: NetCoreAngularApp.Template.sln

The solution contains **15 projects** organized across source, test, and infrastructure concerns.

```
NetCoreAngularApp.Template/
├── src/                               # Application source code
│   ├── NetCoreAngularApp.Template.Api/              # ASP.NET Core Web API (entry point)
│   ├── NetCoreAngularApp.Template.Client/           # Angular 21 SPA (esproj)
│   ├── NetCoreAngularApp.Template.Domain/           # Domain entities and core types
│   ├── NetCoreAngularApp.Template.Application/      # Business logic and services
│   ├── NetCoreAngularApp.Template.Infrastructure/   # Cross-cutting concerns (telemetry, identity)
│   ├── NetCoreAngularApp.Template.Persistence/      # EF Core data access layer
│   ├── NetCoreAngularApp.Template.Migrations/       # EF Core database migrations
│   ├── NetCoreAngularApp.Template.ServiceDefaults/  # .NET Aspire shared service defaults
│   └── NetCoreAngularApp.Template.AppHost/          # .NET Aspire orchestrator
│
├── tests/                             # Test projects
│   ├── NetCoreAngularApp.Template.Api.Tests.Unit/              # API unit tests
│   ├── NetCoreAngularApp.Template.Application.Tests.Unit/      # Application unit tests
│   ├── NetCoreAngularApp.Template.Domain.Tests.Unit/           # Domain unit tests
│   ├── NetCoreAngularApp.Template.Architecture.Tests/          # Layer-direction and no-ASP.NET-Core-in-Domain-or-Application rules (NetArchTest)
│   └── NetCoreAngularApp.Template.Application.Tests.Integration/ # Integration tests (Testcontainers)
│
├── infra/                             # Infrastructure as Code (Azure Bicep)
│   ├── main.bicep                     # Root Bicep template (subscription scope)
│   ├── main.parameters.json           # Parameter values
│   ├── abbreviations.json             # Azure resource naming abbreviations
│   ├── core/
│   │   ├── database/postgresql/       # PostgreSQL Flexible Server
│   │   ├── host/                      # App Service & App Service Plan
│   │   ├── monitor/                   # Application Insights, Log Analytics
│   │   └── security/                  # Key Vault, access policies, secrets
│   └── services/
│       └── api.bicep                  # API-specific infrastructure
│
├── scripts/
│   ├── check.sh                       # Umbrella check: every check, failures only (see AGENTS.md "Checks")
│   ├── check-file-size.sh             # filesize: files over 5000 tokens (bytes/4) fail
│   ├── check-secrets.sh               # secrets: gitleaks over the change (binary or Docker image)
│   ├── check-skills.sh                # skills: every file under .claude/skills/ matches its pin in SHA256SUMS
│   ├── check-unit-tests.sh            # unit-tests: each Application feature and Domain entity has tests
│   └── factory/                       # Factory decision seam (TypeScript run by Node 24; check id `factory`)
│       ├── agent.ts                   # Agent step decisions: reading the CLI's structured answer, agent env, commit/clean check
│       ├── agent.test.ts              # Their tests (node --test)
│       ├── agent-step.ts              # Steps of the agent step action: issue inputs, Claude Code passes, verify
│       ├── prompts/, schemas/         # Agent prompts (agent-step test, review, implement, explore) and answer schemas (implement, explore; drill)
│       ├── decisions.ts               # Pure decisions: trusted sender, trusted comments, claim/skip/refuse/loop cap, release, protected paths
│       ├── decisions.test.ts          # Their tests (node --test)
│       ├── explore.ts                 # Explore decisions: the batch claim, the plan's check (all or nothing), its actions, release
│       ├── explore.test.ts            # Their tests (node --test)
│       ├── explore-step.ts            # Steps of factory-explore.yml: claim the batch, inputs, apply the plan, release
│       ├── github.ts                  # Thin client (REST, GraphQL edit history): reads issues and runs, carries out the actions
│       ├── guard.ts                   # Trust guard steps: sender gate (claude.yml, review, implement, explore, sweep; the App's review hand-off; schedule events go), the agent job's bundle, protected paths before a push
│       ├── implement.ts               # Implement decisions: the draft PR, the answer check, release (blocked, failed before or after the PR)
│       ├── implement.test.ts          # Their tests (node --test)
│       ├── implement-step.ts          # Steps of factory-implement.yml: claim, inputs, answer, draft PR and hand-off, release
│       ├── local-agent.sh             # Local loop: the agent step of a task in a Docker container (copy, no remote, model token only)
│       ├── local-agent-entry.sh       # Its in-container half: copy from bundle, restore, agent-step.ts run, results out
│       ├── local-agent.test.ts        # Each task's prompt, schema, input folder, commit rule vs its workflow; container env (node --test)
│       ├── review.ts                  # Review decisions: standards rules, answer schema and check, linked spec, the COMMENT review
│       ├── review.test.ts             # Their tests (node --test)
│       ├── review-step.ts             # Steps of factory-review.yml: claim, inputs, post verdict and ready, release
│       ├── sweep.ts                   # Sweep decisions: stuck claims, the one factory:alarm issue, watched crons
│       ├── sweep.test.ts              # Their tests, and the schedule-aware event gate (node --test)
│       ├── sweep-step.ts              # Steps of factory-sweep.yml: clear stuck claims, alarm
│       ├── step.ts                    # Runner helpers the step CLIs share: env, outputs, summary, git (GIT_BIN), client, comments.md
│       └── workflows.test.ts          # Guards read off the workflow files: no ${{ }} in run:, gate first, queued concurrency
│
├── .claude/skills/                    # Claude Code skills (tdd, implement, code-review), pinned by SHA256SUMS; protected path
│
├── docs/                              # Topic docs (references in AGENTS.md); agents/ skill setup; adr/ decision records; factory/ spec
│
├── .githooks/
│   └── pre-commit                     # Format + Prettier + file size on staged files; installed by restore (core.hooksPath)
│
├── .github/                           # GitHub configuration
│   ├── actions/
│   │   └── agent-step/action.yml     # Factory: setup, pinned Claude Code CLI, structured answer, commit/clean check
│   ├── workflows/
│   │   ├── build.yml                  # CI: scripts/check.sh, SonarCloud, Snyk
│   │   ├── azure-dev.yml             # CD: Azure deployment via azd
│   │   ├── codeql.yml                # Security: CodeQL scanning
│   │   ├── factory-agent-step.yml    # Factory: agent step on a test issue, by hand (scaffolding)
│   │   ├── factory-explore.yml       # Factory: agent:explore label on issues, findings and a category each (ready, needs-a-human, duplicate)
│   │   ├── factory-implement.yml     # Factory: agent:implement label on an issue, draft PR by the App, hand-off to review
│   │   ├── factory-review.yml        # Factory: agent:review label on an in-repo PR, cold review, fix commits, verdict
│   │   ├── factory-sweep.yml         # Factory: daily sweep of stuck claims, failed runs and silent crons (factory:alarm)
│   │   └── jekyll-gh-pages.yml       # Docs: GitHub Pages
│   ├── pull_request_template.md
│   └── ISSUE_TEMPLATE/               # Bug report, feature request templates
│
├── .devcontainer/                     # Dev container configuration
│   └── devcontainer.json
│
├── .containers/                       # Docker volume data
│   ├── db/                            # PostgreSQL init scripts
│   └── db_data/                       # PostgreSQL persistent data
│
├── docker-compose.yml                 # Docker Compose: API, PostgreSQL, SonarQube
├── docker-compose.override.yml        # Local development overrides
├── docker-compose.dcproj              # Docker Compose project file
│
├── NetCoreAngularApp.Template.sln     # Visual Studio solution
├── global.json                        # .NET SDK version (10.0.100)
├── .config/dotnet-tools.json          # Local .NET tools: dotnet-ef (EF Core runtime version), dotnet-stryker
├── Directory.Build.props              # Global build properties (net10.0, analyzers)
├── Directory.Build.targets            # Global build targets (format on Release build, Git hook install on restore)
├── Directory.Packages.props           # Centralized NuGet package versions
├── azure.yaml                         # Azure Developer CLI config
├── nuget.config                       # NuGet sources
├── .editorconfig                      # Code style rules
├── .gitignore                         # Git ignore patterns
├── .dockerignore                      # Docker ignore patterns
├── README.md                          # Project documentation
└── LICENSE                            # License file
```

## Project Reference Graph

```
Api (Entry Point)
├── Client (Angular SPA)
├── Infrastructure
│   └── Application
│       └── Domain
├── Persistence
│   └── Application
│       └── Domain
├── Migrations
└── ServiceDefaults

AppHost (Aspire Orchestrator)
├── Coordinates Api
├── Coordinates Client
├── Provisions PostgreSQL
└── Provisions Application Insights
```

## Key Configuration Files

| File | Purpose |
|------|---------|
| `global.json` | Pins .NET SDK to 10.0.100 |
| `.config/dotnet-tools.json` | Tool manifest: pins `dotnet-ef` to the EF Core runtime version and `dotnet-stryker` (mutation on the diff); `dotnet tool restore` installs them |
| `Directory.Build.props` | Sets TargetFramework (net10.0), enables nullable, treats warnings as errors |
| `Directory.Packages.props` | Central package version management (45+ packages) |
| `.editorconfig` | Code style and formatting rules |
| `.gitattributes` | Line endings: LF in the repository, CRLF checkout for `*.cs`, LF for `*.sh` |
| `azure.yaml` | Azure Developer CLI app definition (App Service host) |
| `nuget.config` | NuGet package source configuration |

## Docker Compose Services

| Service | Image | Port | Purpose |
|---------|-------|------|---------|
| `netcoreangularapp.template.api` | Custom (Dockerfile) | 5000/5001 | ASP.NET Core API + Angular SPA |
| `postgres` | postgres:17 | 5432 | Application database |
| `sonarqube` | sonarqube:community | 9000 | Code quality analysis |
| `sonarqube.db` | postgres:17 | - | SonarQube backend database |
