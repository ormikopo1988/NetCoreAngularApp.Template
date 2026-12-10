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
7. Collect backend test coverage and factory decision-seam coverage (`node --test` lcov over `scripts/factory`; the thin client `github.ts` and the CLIs `agent-step.ts`, `review-step.ts`, `implement-step.ts`, `mutation-step.ts`, their shared runner helpers `step.ts`, and `guard.ts` are excluded from coverage, proved by the live agent-step, review and implement runs), then end SonarCloud analysis, with its quality gate (when `SONAR_TOKEN` is set)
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

### factory-agent-step.yml -- Factory agent step test (scaffolding)

**Trigger**: `workflow_dispatch` by hand, inputs `issue` (number) and `drill` (`none` or `invalid-answer`)
**Purpose**: runs the agent step, composite action `.github/actions/agent-step` ([`docs/factory/spec.md`](factory/spec.md) §3 "Agent harness", §7 step 13), on a test issue. A gate first: the dispatcher and the issue author must both be in `FACTORY_TRUSTED_IDS`; the issue text goes into input files outside the work tree (`issue.md`, and `comments.md` with only OWNER, MEMBER and COLLABORATOR comments that carry no `<!-- factory:` marker). The action sets up .NET (`global.json`) and Node 24, runs `npm ci`, `dotnet restore` and `dotnet tool restore`, pulls `postgres:17`, and installs the pinned Claude Code CLI (`@anthropic-ai/claude-code-linux-x64`, native binary, `--ignore-scripts`). One process (`scripts/factory/agent-step.ts run`, which reads its code, the prompt and the schema before the agent starts) runs a work pass (`claude -p`, `stream-json`) with only the model token, `HOME`, `PATH`, `DOTNET_*` and `NUGET_PACKAGES` in the agent's environment. An answer pass follows on the same session (`--resume`, `--tools ""`, `json`, `--json-schema`); the CLI validates the answer against the schema and retries twice (`MAX_STRUCTURED_OUTPUT_RETRIES=3`, which counts attempts), else the run fails; a valid answer is written to `output.json`. The run also fails when the tree is dirty, when the commits change a protected path (spec §6 item 8; `git diff --no-renames`), or when there is no commit and the answer is not `status: blocked` (input `commit-required: 'false'` drops that rule: review). The transcript, the answers and `work.patch` are uploaded as an artifact (14 days). Nothing is pushed. Drill `invalid-answer` swaps in a schema no answer can match. Decisions live in `scripts/factory/agent.ts`, tested by check `factory`.
**Secrets**: `CLAUDE_CODE_OAUTH_TOKEN` (agent process only); the gate reads the issue with the read-only `GITHUB_TOKEN`

### factory-review.yml -- Factory review (in-repo PRs)

**Trigger**: label `agent:review` on a PR whose head is in this repository (`pull_request: labeled`; job `if` on the label and `head.repo.full_name`), by a trusted person or, as implement's hand-off, by the App's bot (`FACTORY_APP_BOT_ID`) on its own PR. On `pull_request` the workflow and scripts come from the PR itself, so only people with write access can change them.
**Purpose**: a cold review ([`docs/factory/spec.md`](factory/spec.md) §5 "Review (in-repo PRs)", §7 step 15). Four jobs (spec §6 item 6, #88, #35): `claim` (App token, no agent) gates, claims and uploads the input files; `agent` (no App token) checks out the commit `claim` read from, runs the agent step and uploads a git bundle of its commits and `output.json`; `publish`, on a fresh runner, checks out that same commit, mints the App token, verifies the bundle with `guard.ts bundle` (one head, on top of the start commit, fetched into `refs/factory/agent`, never checked out) and does the rest. Trusted-sender gate (`guard.ts sender`) before any token; claim (`agent:review` off, `agent:in-progress` on, a status comment marked `<!-- factory:review -->`; refused on an outsider edit of the PR text after the label; loop cap 3 runs per PR, then `needs-a-human`). Input files (`scripts/factory/review-step.ts inputs`): `pr.diff` (three-dot against `origin/<base>`), `standards.md` from the **base** branch (the PR cannot loosen its own rules), `issue.md` (the issue named by `Closes #n`, only when trusted people wrote and edited it and its label and rename history fits one read of 100, else "No spec" and why), `comments.md` (trusted PR comments). The answer schema is built from the base standards' `##` headings, so a finding's `rule` is a real heading or `none`. The agent step (`commit-required: 'false'`: fix commits are optional, made through the pre-commit hook) runs `scripts/factory/prompts/review.md`. A plain step runs `guard.ts paths <start-sha> <head>` on the agent's own commits, then pushes them to the head branch with the App token (never forced). `review-step.ts post` re-checks `output.json`, posts one review with `event: COMMENT` only (body: verdict under fixed headings Spec, Standards, Tests, Risk, Findings, Mutation, Rules wanted and not found, Fix commits; marked `<!-- factory:review:verdict -->`; findings on lines inside the diff's hunks also go inline; on HTTP 422 it posts without inline comments), then marks a draft PR ready. Job `mutation` (no token, #35) runs `mutation-step.ts` (Stryker.NET); `post` adds its survivors and unmutated files. Release in an `always()` step of `publish`, judged on the agent job's result too (failure: `agent:blocked` and a comment). One run per PR at a time (workflow-level group `factory-review-<pr>` for the trigger label only, never cancelled). Decisions in `scripts/factory/decisions.ts` and `review.ts`, tested by check `factory`.
**Secrets**: `FACTORY_APP_CLIENT_ID` and `FACTORY_APP_PRIVATE_KEY` (token: contents, issues and pull requests write), `CLAUDE_CODE_OAUTH_TOKEN` (agent process only)

### factory-implement.yml -- Factory implement

**Trigger**: label `agent:implement` on an issue (`issues: labeled`; job `if` on the label). Runs from the default branch.
**Purpose**: an issue becomes a draft PR by the App ([`docs/factory/spec.md`](factory/spec.md) §5 "Implement", §7 step 16). Three jobs (spec §6 item 6, #88): `claim` (App token, no agent) gates, claims and uploads the input files; `agent` (no App token) checks out the commit `claim` read from, runs the agent step and uploads a git bundle of its commits and `output.json`; `publish`, on a fresh runner, checks out that same commit, mints the App token, verifies the bundle with `guard.ts bundle` (one head, on top of the start commit, fetched into `refs/factory/agent`, never checked out) and does the rest. Trusted-sender gate (`guard.ts sender`) before any token; claim (`agent:implement` off, `agent:in-progress` on, a status comment marked `<!-- factory:implement -->`; refused on an outsider edit of the issue text after the label; loop cap 2 runs per issue, then `needs-a-human`). `scripts/factory/implement-step.ts inputs` writes `issue.md` and `comments.md` (trusted comments only) and names the branch `agent/issue-<n>-<run id>`, which the agent job creates. The agent step runs `scripts/factory/prompts/implement.md` with `schemas/implement.schema.json` (`{status: done|blocked, summary, blocked_reason?}`); `implement-step.ts answer` re-checks `output.json`. On `done`: `guard.ts bundle`, then a plain step runs `guard.ts paths <start-sha> <head>` and pushes the branch with the App token (never forced); `implement-step.ts pr` opens a draft PR (issue title; body `Closes #n` first, the agent's summary with HTML comments and closing keywords defused, the run link) and hands off by labelling it `agent:review` (no `|| true`), which starts `factory-review.yml` as the App's bot. Release in an `always()` step: success takes `agent:in-progress` off; a `blocked` answer adds `agent:blocked` and quotes the agent's reason; a failure adds `agent:blocked` and says to re-apply `agent:implement`, or, after the PR opened, to label the PR `agent:review`. One run at a time repository-wide (workflow-level group `factory-implement` for the trigger label only, never cancelled). Decisions in `scripts/factory/decisions.ts` and `implement.ts`, tested by check `factory`.
**Secrets**: `FACTORY_APP_CLIENT_ID` and `FACTORY_APP_PRIVATE_KEY` (token: contents, issues and pull requests write), `CLAUDE_CODE_OAUTH_TOKEN` (agent process only)

### factory-sweep.yml -- Factory sweep

**Trigger**: `schedule` daily (`23 5 * * *`, UTC) from the default branch, and `workflow_dispatch` by hand.
**Purpose**: watches the orchestration ([`docs/factory/spec.md`](factory/spec.md) §6 item 11, §7 step 18). Gate (`guard.ts sender`) before any token: a schedule run has no sender and goes (spec §6 item 10), a dispatch needs a sender in `FACTORY_TRUSTED_IDS`. `scripts/factory/sweep-step.ts claims` clears `agent:in-progress` on open issues and PRs claimed more than 90 min ago (the label's latest `LabeledEvent`) whose claiming run (from the App's last `<!-- factory:implement -->` or `<!-- factory:review -->` comment) is `completed` or gone: `agent:blocked` on, and a comment marked `<!-- factory:sweep -->` naming the trigger to re-apply. `sweep-step.ts alarm` reads the runs of every `factory-*.yml` workflow from the last 48 h and the factory workflows with a `schedule:` trigger (not the sweep itself); runs that ended `failure`, `timed_out` or `startup_failure`, and crons with no scheduled run for 24 h or not `active`, go in one comment (marked `<!-- factory:alarm -->`) on the App's open `factory:alarm` issue, or open it when none is open. A run the App already named on an alarm issue is not reported again; issues and comments by anyone else count for nothing. GitHub's email when it disables a schedule covers the sweep's own silence. Decisions in `scripts/factory/sweep.ts`, tested by check `factory`.
**Secrets**: `FACTORY_APP_CLIENT_ID` and `FACTORY_APP_PRIVATE_KEY` (token: actions read, issues and pull requests write)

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
| `scripts/check.sh` | Local (Linux, Git Bash) and build.yml (the required PR check) | Runs restore, build, backend tests, `dotnet format`, Prettier, ESLint, Angular tests and build, npm install-script allowlist (`allow-scripts`), file size (`scripts/check-file-size.sh`), every unit has tests (`scripts/check-unit-tests.sh`), architecture tests (`arch`, layer direction and no ASP.NET Core in Domain or Application), EF model/migration agreement (`dotnet ef migrations has-pending-model-changes` via the pinned tool), gitleaks secret scan (`scripts/check-secrets.sh`), factory decision tests (`factory`: `tsc -p scripts/factory`, type check only, and `node --test` over `scripts/factory`); failures only with a fix line, then a clean-tree check (`--list`, `--quick`, ids) |
