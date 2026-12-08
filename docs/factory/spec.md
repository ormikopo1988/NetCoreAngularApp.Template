# Software factory: NetCoreAngularApp.Template

Written 2026-12-05 by the software-factory skill. Platform: GitHub. Mode: adopt (an `@claude` mention workflow already exists). Surveyed on `main` at `97bf92e`.

## 1. Problem

The owner maintains this repository alone and their own time is the bottleneck. Ideas become code only when the owner sits down and writes them; nothing turns a written-down request into a reviewed change without them. The goal: file an issue, get back a draft pull request that already passes the build, tests and a review, so the owner's work shrinks to reading and approving. Review wait is not the pain: the 9 PRs in history were all opened and merged by the owner, most within minutes (seen, `gh pr list`). Baseline (seen, 2026-12-05): 0 issues ever filed, 9 PRs, 0 PRs written by an agent through the tracker (3 commits by `claude[bot]` came from ad-hoc `@claude` mentions).

**Stop rule.** The baseline is zero by construction (no issues have ever been filed), so the first month is the measurement. If, after 4 issues labelled `agent:implement`, fewer than 1 resulting PR is mergeable with review edits only, stop before building explore, decompose/queue and retro: sharpen the standards and checks from the failed attempts, then try 4 more.

**First month.** The owner files at least 4 issues labelled `agent:implement`. Success: at least 2 factory PRs merged with only review edits (no rewrite), each costing the owner under 30 minutes, counted from PR history and a line per PR in `docs/factory/baseline.md`. That result opens the throttle: explore may label easy calls `agent:implement` directly instead of `ready`, and the next task in the build order starts.

## 2. Codebase survey

Machine: owner's laptop, Windows 11 Home 10.0.26300, Git Bash, Docker 29.10.1, .NET SDK 10.0.102 and 11.0.100 installed (global.json resolves 10.0.102), Node v22.23.2, npm 10.9.8 (CI uses Node 24.x). Date 2026-12-05. Measured in a fresh `git clone --branch main` of origin (no global `core.autocrlf`, so files check out as committed), `GITHUB_ACTIONS=true` (matches CI: skips the Release-build `dotnet format` target in `Directory.Build.targets`), hooks path set to `/dev/null` in the copy. No container stood in for the OS; CI is `ubuntu-latest`. Durations are cold / warm.

| Row | Answer |
| --- | --- |
| Shape | App with a UI: Angular SPA (`src/NetCoreAngularApp.Template.Client`) + ASP.NET Core API (`src/NetCoreAngularApp.Template.Api`) + .NET Aspire AppHost, one solution `NetCoreAngularApp.Template.sln`. Not a monorepo of packages. |
| Languages and frameworks | C# on `net10.0` (`Directory.Build.props`), SDK `10.0.100` rollForward `latestFeature` (`global.json`), resolved 10.0.102. EF Core 10.0.8 + Npgsql 10.0.1, Aspire 13.3.2, xunit.v3 3.2.2 on VSTest, FluentAssertions 8.10.0 (`Directory.Packages.props`, central package management). Angular 19, NgModule-based, TypeScript strict, Karma/Jasmine (`src/NetCoreAngularApp.Template.Client/package.json`). Node 24.x in CI (`.github/workflows/build.yml`). |
| Units of behaviour | Application feature folders, e.g. `src/NetCoreAngularApp.Template.Application/WeatherForecasts/`; entry points are the services each layer registers in its `DependencyInjection.cs` (`Add*()`), exposed over HTTP by `src/NetCoreAngularApp.Template.Api/Controllers/`. |
| Import rule between units | Clean architecture, inward only (`docs/architecture.md:5`): Domain → nothing; Application → Domain; Infrastructure, Persistence → Application; Api → all outer. Enforced only by `ProjectReference`s; MSBuild refuses project cycles, so 0 cycles today. No test enforces the direction; no rule between feature folders. |
| Install | `dotnet restore ./NetCoreAngularApp.Template.sln`: **fails**, 4 s / 2 s. NuGet audit warnings are errors, and 4 projects fail: Api, Api unit tests, Application integration tests, AppHost. Advisories: Aspire.Hosting 13.3.2 (GHSA-f7vh-h5g3-7jrh, high), Aspire.Dashboard.Sdk.win-x64 13.3.2 (GHSA-4g86-54fm-h9h8, critical), MessagePack 2.5.192 (12 advisories, 2 high), Microsoft.OpenApi 2.0.0 (GHSA-v5pm-xwqc-g5wc, high), SSH.NET 2025.1.0 (2 high; transitive, source not traced). `npm ci` in the client: 66 s / 66 s. |
| Build and type check | `dotnet build ./NetCoreAngularApp.Template.sln -c Release --no-restore`: **fails**, 19 errors, 77 s / 3 s; the 4 projects above do not build. No code generation first. Warnings as errors everywhere (`TreatWarningsAsErrors`, `AnalysisMode All`, SonarAnalyzer.CSharp). The solution build includes the client `.esproj`. Angular `npm run build`: 11 s / 6 s (TypeScript strict, `strictTemplates`). |
| Format and lint | `dotnet format ./NetCoreAngularApp.Template.sln --verify-no-changes --no-restore`: **fails**, 17 s / 17 s, 34 errors (32 `WHITESPACE`, 2 `IMPORTS`). Hypothesis: line endings; `.editorconfig` asks CRLF, there is no `.gitattributes`, and a checkout without `core.autocrlf` gets LF. CI does not run it. Frontend: no Prettier, no ESLint. Custom rules: none born from incidents; `.editorconfig` severities plus analyzer packs. |
| Test suites | `dotnet test NetCoreAngularApp.Template.sln -c Release --no-restore --no-build` (VSTest): **fails**, 3 s / 2 s: Domain unit 21 passed, Application unit 5 passed; Api unit tests and Application integration tests not built (restore). Integration tests start `postgres:17` via Testcontainers and need Docker. `ng test --watch=false --browsers=ChromeHeadless`: 19 s / 6 s, 2 tests, starts ChromeHeadless; no npm script for it and CI does not run it. |
| Tree after tests | **Dirty**: `src/NetCoreAngularApp.Template.Client/package-lock.json` rewritten (+98/-26) after the cold pass. Hypothesis: the solution build's `.esproj` runs `npm install`. No switched-off tests found (0 skipped). |
| Umbrella command | none | Missing | `scripts/check.sh`: ids `restore build format test-unit test-int prettier eslint ngtest ngbuild filesize arch ef-pending secrets`; `--list`; `--quick` skips `test-int ngtest ngbuild`; runs past failures; prints only failures, each with a fix line | Planted: a misformatted `.cs` file makes `scripts/check.sh format` exit 1 and print `run: dotnet format ./NetCoreAngularApp.Template.sln` |
| Pre-commit hook | none: no `.husky`, `core.hooksPath` unset, `.git/hooks` holds only samples (seen). `Directory.Build.targets` runs `dotnet format` on local Release builds instead. |
| External systems | PostgreSQL (integration tests: Testcontainers `postgres:17`, `tests/NetCoreAngularApp.Template.Application.Tests.Integration/NetCoreAngularAppDbContainer.cs`); Application Insights (connection string only). |
| Start command | `dotnet run --project src/NetCoreAngularApp.Template.AppHost` (Aspire: Postgres container, API, Angular `npm start`). Not measured: AppHost restore fails today (row Install). |
| Personas | Not applicable: no authentication (no `AddAuthentication`/`[Authorize]` in `src/`; `Infrastructure/Identity/CurrentUser.cs` is a stub with an `Id`). |
| Large files | Over 5000 tokens: `src/NetCoreAngularApp.Template.Client/package-lock.json` (~151,141 tokens, lock file), `infra/core/monitor/applicationinsights-dashboard.bicep` (~10,953 tokens, generated dashboard template), and this spec (~9,800 tokens, once merged). No binaries. Generated, under the limit: `src/NetCoreAngularApp.Template.Migrations/Migrations/*.Designer.cs`, `ApplicationDbContextModelSnapshot.cs`. |
| Secrets | gitleaks (container `zricethezav/gitleaks:latest`), full history of `main`, 84 commits: **1 finding**, `generic-api-key` at `src/NetCoreAngularApp.Template.AppHost/appsettings.json:13` (App Insights `InstrumentationKey`), since commit `6970200` (initial commit), still present. Owner states it is a dummy that never pointed at a real resource (decided); stays listed until replaced and allow-listed (build step 1). No scanner runs in CI. |
| Line endings and links | No `.gitattributes`. `.editorconfig` asks CRLF for C#. `core.autocrlf=true` in the owner's checkout only. 0 symlinks. Developer OS: Windows 11 (owner); CI Linux. |
| Agent environment | `CLAUDE.md` imports `AGENTS.md` (steering file: overview, architecture, commands, conventions, patterns, testing, version sync points, docs maintenance); no dead pointers. Present: `docs/architecture.md`, `docs/tech-stack.md`, `docs/project-structure.md`, `docs/domain-and-features.md`, `docs/devops-and-infrastructure.md`. Absent: standards file, glossary, decision records, `.claude/` settings or skills (none tracked). `AGENTS.md` lists commands but not their durations or a symptom table. |
| Existing factory | `.github/workflows/claude.yml`: `anthropics/claude-code-action@v1`, starts on any comment, review or issue containing `@claude`, from **anyone**; permissions read-only plus `id-token: write`; uses secret `CLAUDE_CODE_OAUTH_TOKEN`. Runs seen 2026-04-10/11; 3 commits by `claude[bot]`. Ruleset `main` also requests Copilot code review on push and on drafts. |
| Public or private | **Public** (seen). 1 fork, 0 PRs from forks; all 9 PRs from `ormikopo1988` branches. Issue templates `bug_report.md`, `feature_request.md` invite outsiders. |
| Error messages | Partial. `NU1903` names the package and links the advisory but not the fix (bump the version). Analyzer errors carry an id and a docs link. No check says how to fix in its own words. |

Other findings from the survey:

- **Deploy red on every push to `main`**: `Provision infra and deploy app` (`.github/workflows/azure-dev.yml`) failed on all 5 pushes seen, 2026-04-10 to 2026-05-14 (`gh run list`). Build step 2.
- **PR check not required**: ruleset `main` (id 8843559) requires 1 approval, thread resolution, CodeQL (errors / high+), Copilot review; no required status check, so `Build` can be red and the PR still merges. Repository admin role bypasses always.
- **Main does not build from a fresh clone** (rows Install, Build, Test suites). Hypothesis: the next PR's `Build` run is red on Linux too (only the dashboard advisory is Windows-specific). The last `Build` runs (2026-04-11) were green, before these advisories. Settled by build step 2.
- **Format check red and not in CI** (row Format and lint); **tree dirty after build** (row Tree after tests). Build step 3.

## 3. Slots

| Slot | Product (seen) or (read) | Facts, every sentence ending (seen), (read) or (decided) |
| --- | --- | --- |
| Ticket tracker | GitHub Issues (seen) | Issues enabled, 0 issues, only GitHub's default labels (seen). Labels are the state machine (decided). |
| Ticket sources | The owner, by hand (decided) | Outsiders can file through the issue templates, but their issues start nothing until the owner labels them (decided). Duplicates: the owner files by hand; explore closes duplicates against the oldest open issue (decided). Not chosen: feedback button, monitor. |
| Git host | GitHub (seen) | Default branch `main`, ruleset 8843559 active (seen). Merge methods merge and squash (seen). |
| Orchestrator | GitHub Actions (seen) | Triggers by event, one workflow per task (decided): `issues: labeled` for implement, explore, decompose; `pull_request: labeled` for in-repo review; `pull_request_target: labeled` for fork review; `pull_request: closed` (merged) for retro; a cron plus `workflow_dispatch` for the queue (decided). |
| Runner | GitHub-hosted `ubuntu-latest` (seen in `build.yml`) | 4 vCPU / 16 GB for public repositories (read). Job limit 6 h (read); agent jobs set 60 min, plain jobs 10 min (decided). Public repository: Actions minutes free, 20 concurrent jobs on the free plan (read). Docker present, Testcontainers integration tests passed there on 2026-04-11 (seen, PR runs). |
| Observability platform | None (decided) | Actions run pages plus the agent transcript uploaded as an artifact on every agent run, 14-day retention (decided). |
| Agent harness | Claude Code CLI, version pinned in the workflow (decided) | `claude-code-action@v1` already runs here (seen); factory tasks call the CLI directly at a pinned version for control over prompt files and output (decided). Structured answer: a second `claude -p` pass over the same session with `--output-format json --json-schema` and no tools; the CLI validates the answer against the schema and asks again with the errors, twice at most: `MAX_STRUCTURED_OUTPUT_RETRIES=3`, which counts attempts, first answer included (seen 2026-12-08, CLI 2.1.337: runs 48105814505 valid answer, 48105807829 drill red "after 3 attempts", #27). The agent step reads its code, prompt and schema before the agent starts, so the agent cannot change how its run is judged (decided, #27). Model: the subscription default, no `--model` (decided; `claude-sonnet-5-5` on 2026-12-08). No `--max-turns`: the job timeout is the brake until real turn counts exist (decided, #27). A `blocked` answer needs no commit; every answer needs a clean tree (decided, #27). |
| Model credential | Claude subscription OAuth token (seen) | Secret `CLAUDE_CODE_OAUTH_TOKEN`, set 2026-04-10 (seen). The owner's subscription pays and its usage limits are shared with the owner's own use (decided). Only agent steps receive it (decided). Fallback if month 1 shows throttling or blocks the owner's own work: a separate Anthropic API key with a monthly spend cap, swapped in as one secret (decided). |
| Identity for writes | A GitHub App installed on this repository only (decided) | Permissions: Issues RW, Pull requests RW, Contents RW, Actions RW (dispatch), Metadata R; never Workflows, never Administration (decided). Token minted per step by `actions/create-github-app-token` (read). PRs authored by `<app>[bot]`, so the owner's approval is a real review under the ruleset (decided). It never approves (code posts only `COMMENT` reviews) and never merges (no step calls merge; not a ruleset bypass actor) (decided). |

Product facts:

- Plan: personal account, public repository; Actions minutes free (read).
- Job time limit 6 h on GitHub-hosted runners (read).
- Identity: GitHub App (decided); the App path itself is unseen here (read).
- Who can label: users with triage or write; today only the owner (seen: single collaborator, viewer permission ADMIN).
- Public (seen); fork PRs on `pull_request` get no secrets (read).
- "Allow GitHub Actions to create and approve pull requests" is off (`can_approve_pull_request_reviews: false`) (seen); default workflow token read-only (seen).
- Schedules are best effort, and GitHub disables them after 60 days without activity in a public repository (read).
- API rate limit per App installation is shared by every run (read).
- The built-in `GITHUB_TOKEN` starts no workflows; every write that must chain uses the App token (read).

## 4. Brakes

| Concept | Here today | Grade | Carrier | Proof |
| --- | --- | --- | --- | --- |
| Umbrella command | none | Missing | `scripts/check.sh`: ids `restore build format test-unit test-int prettier eslint ngtest ngbuild filesize arch ef-pending secrets`; `--list`; `--quick` skips `test-int ngtest ngbuild`; runs past failures; prints only failures, each with a fix line | Planted: a misformatted `.cs` file makes `scripts/check.sh format` exit 1 and print `run: dotnet format ./NetCoreAngularApp.Template.sln` |
| Pre-commit hook | none | Missing | `.githooks/pre-commit` (format + Prettier + file size on staged files, target under 15 s); an MSBuild target in `Directory.Build.targets` sets `core.hooksPath=.githooks` on restore outside CI; runs verify through `git rev-parse --git-path hooks` | Planted: staging a misformatted `.cs` file and committing is refused |
| Build and types, warnings as errors | `TreatWarningsAsErrors`, `AnalysisMode All` (`Directory.Build.props`); TS `strict` + `strictTemplates` | Partial (capability): restore and build red today | Package bumps (build step 2) | Seen: NuGet audit warnings fail restore as errors; planted: an unused variable in `Domain` fails `build` |
| Format | `dotnet format --verify-no-changes` red (34 errors), not in CI; no Prettier | Partial (capability) | `.gitattributes` (`*.cs text eol=crlf`), one formatting pass, the check in CI; Prettier with `--check` for the client | Planted: extra blank line in a `.cs` file fails `dotnet format --verify-no-changes`; unformatted `.ts` fails `prettier --check` |
| Lint with custom rules | .NET analyzers + SonarAnalyzer; no frontend linter | Partial (capability): no ESLint; no rule born from an incident | angular-eslint (read) for the client; `.editorconfig` severities and ESLint rules whose messages cite `docs/standards.md` headings | Planted: an unused import in a component fails `eslint` |
| Import boundaries | `ProjectReference`s only | Partial (capability) | NetArchTest.Rules (read) in a new `tests/NetCoreAngularApp.Template.Architecture.Tests`: Domain depends on nothing, Application on Domain only, no Application type references Infrastructure/Persistence namespaces | Planted: a type in namespace `NetCoreAngularApp.Template.Persistence` compiled inside the Application project, used from an Application type, fails `arch` (a bare `using NetCoreAngularApp.Template.Persistence;` fails `build` first with CS0246, and a real Application → Persistence `ProjectReference` is a cycle MSBuild refuses, MSB4006) |
| Every unit has tests | none; coverage only in SonarCloud | Missing | `scripts/check-unit-tests.sh`: each folder under `Application/` and `Domain/Entities/` has a matching test folder; message shows a first test | Planted: a new `Application/Foo/` folder with no tests fails |
| Real infrastructure per test | Testcontainers `postgres:17` | Exists (blocked today: the project does not restore) | Package bumps (build step 2) | Seen in CI 2026-04-11; planted: a column rename without migration fails them |
| Tree clean after tests | dirty: `package-lock.json` rewritten by the build | Missing | Find what rewrites the lock (hypothesis: `.esproj` `npm install`), stop it; last step of `scripts/check.sh`: `git status --porcelain` must be empty | Planted: a test that writes `tmp.txt` in the repository fails the umbrella |
| File-size limit | none | Missing | `scripts/check-file-size.sh`: tracked file bytes / 4 > 5000 fails; exempt `package-lock.json`, `*.Designer.cs`, `*ModelSnapshot.cs`, `infra/core/monitor/applicationinsights-dashboard.bicep`, `docs/factory/*.md`; message says split by feature | Planted: a 25 KB `.cs` file fails `filesize` |
| Model and migrations agree | none | Missing | `dotnet ef migrations has-pending-model-changes -p src/NetCoreAngularApp.Template.Migrations -s src/NetCoreAngularApp.Template.Api` (read) | Planted: a new property on an entity with no migration fails `ef-pending` |
| Pinned tools | SDK in `global.json`, npm lock; `dotnet-ef 10.0.5` installed ad hoc in `build.yml` against EF 10.0.8 | Partial (capability) | `.config/dotnet-tools.json` pinning `dotnet-ef` to the EF runtime version; `dotnet tool restore` in the umbrella; `AGENTS.md` version-sync table updated | Planted: removing the manifest makes `ef-pending` fail with `run: dotnet tool restore` |
| Install-script allowlist | none; `npm ci` runs every install script | Missing | `@lavamoat/allow-scripts` (read) with an allow list in `package.json` | Planted: adding a package with a `postinstall` not on the list fails `npm ci` in the umbrella |
| Secrets kept out | none in CI; one-off scan here found 1 (dummy) | Partial (capability) | `gitleaks/gitleaks-action` (read) in the PR check, full history on `main`, diff on PRs; `.gitleaksignore` holding the dummy's fingerprint | Planted: a fake `ghp_…` token in a test file fails `secrets` |
| Mutation on the diff | none | Missing | Stryker.NET `--since:main` (read), outside the umbrella; survivors posted by review as comments | Planted: deleting an assertion in a changed test leaves a surviving mutant in the report |
| PR check run | `build.yml` on PRs to `main` (restore, build, backend tests, Angular build), not required; no format, lint or frontend tests; `paths-ignore` on README etc. | Partial (platform) | `build.yml` calls `scripts/check.sh`; ruleset adds required status check `Build code, run tests and analyze codebase`; `paths-ignore` removed so a required check is never missing (read) (admin: owner) | Planted: a PR with a format violation cannot merge |
| Ratchets | none | Not applicable today: every new rule above passes or is fixed in its own step | `scripts/ratchets/<rule>.txt`, shrink-only, checked by the umbrella, if a future rule lands with failing files | Planted: adding a line to a ratchet file fails |

Standards: `docs/standards.md`, one rule per `##` heading so a review can cite it. First rules: inject the clock (`TimeProvider`, registered in `Infrastructure/DependencyInjection.cs`); errors travel as `IResult<T>` values and map to HTTP in `ResultExtensions.AsActionResult()` (`docs/architecture.md:141`); one transaction per request; no query inside a loop; paginate every list endpoint; parse at the edge (controllers validate, Application trusts its inputs); one definition per enum, shared with the client through the API contract; layer direction as in `docs/architecture.md`; derive, do not store. A **checks to build** list sits at the end of the file, fed by review verdicts and retro.

## 5. Accelerators

Throttle: every trigger is a label the owner applies by hand, except retro (every merged factory PR, month 1) and the queue (a cron that does nothing unless a spec carries `agent:implement-spec`). One implement-type run at a time repository-wide.

### Review (in-repo PRs)

- **Trigger**: label `agent:review` on a PR whose head is in this repository, applied by the owner or by the implement or retro run's hand-off step (`pull_request: labeled`, job `if` on label name and `head.repo.full_name == github.repository`). The App's hand-off passes the sender gate only as the App's bot (repository variable `FACTORY_APP_BOT_ID`) labelling `agent:review` on a PR that bot opened; `FACTORY_TRUSTED_IDS` stays people only (decided, #30).
- **Inputs**: cold checkout of the head; three-dot diff against the current base; `docs/standards.md` as on the base branch, so the PR cannot loosen its own rules (decided, #29); the issue named by `Closes #n` (else "no spec"), only when trusted people wrote and edited it and its rename history was read in full, since no trigger label approves its text (decided, #29); trusted comments only.
- **Outputs**: fix commits through the hook, pushed by a plain step to the same branch after `guard.ts paths` on the agent's own commits; one review, `event: COMMENT` only, whose body is the verdict with fixed headings (Spec, Standards, Tests, Risk, Findings, Rules wanted and not found, Fix commits) rendered by code from the answer, and whose inline comments are the findings on lines inside the diff's hunks (the rest stay in the body; GitHub refuses a review with a comment outside the diff) (decided, #29). Schema: `{verdict: pass|fail, spec, standards, tests, risk, findings: [{path, line, rule, text}], rules_missing: [string]}`, `rule` a closed enum of the base standards' `##` headings plus `none`, built at run time, max 30 findings (decided, #29: the four heading texts are in the answer so code, not the agent, writes the headings). The post step re-checks `output.json` against the same limits before acting on it.
- **Labels moved**: `agent:review` → `agent:in-progress` → none; PR marked ready after a valid verdict. On failure `agent:blocked` + status comment with run link.
- **No double work**: concurrency group `factory-review-<pr>` on the job, never cancelled (a third label while one run is going replaces the pending second: §6 known limits); the `agent:in-progress` claim.
- **Human re-entry**: the owner reads the ready PR and approves or comments; re-applying `agent:review` starts a new review.
- **Loop cap**: 3 review runs per PR, counted from the factory's status comments marked `<!-- factory:review -->`; at the cap the run ends on `needs-a-human`.
- **Needs first**: standards file, umbrella, pre-commit hook, required PR check, trust.

### Implement (first useful task)

- **Trigger**: label `agent:implement` on an issue, applied by the owner (`issues: labeled`).
- **Inputs**: issue title and body (trusted author or approved by the label), trusted comments, explore findings comments (not read yet: explore is step 21, and the App's comments are filtered out today), `AGENTS.md`, `docs/standards.md`.
- **Outputs**: commits on `agent/issue-<n>-<run_id>`; draft PR by the App with `Closes #<n>` and the run link; hand-off applies `agent:review` to the PR (never `|| true`). Schema: `{status: done|blocked, summary, blocked_reason?}`. The PR title is the issue's; the body puts the code's `Closes #<n>` first, then the agent's summary with HTML comments and other closing keywords defused, so merging closes only this issue (decided, #30). A `blocked` answer opens no PR: `agent:blocked` and a comment quoting the reason (decided, #30).
- **Labels moved**: `agent:implement` → `agent:in-progress` → none, PR gets `agent:review`. Failure: `agent:blocked`; after the PR opened, the comment says re-label the PR.
- **No double work**: concurrency group `factory-implement` on the job (repository-wide, one at a time), never cancelled; claim label.
- **Human re-entry**: review of the PR; or `agent:blocked`/`needs-a-human` on the issue, cleared by putting `agent:implement` back.
- **Loop cap**: 2 implement runs per issue, counted from `<!-- factory:implement -->` status comments; then `needs-a-human`.
- **Needs first**: review task, everything review needs, agent step proven on a test ticket.

### Explore

- **Trigger**: label `agent:explore` on an issue, applied by the owner only. No clock: outsiders' issues get no automatic explore (decided).
- **Inputs**: issue text and trusted comments; the codebase; may run the tests to reproduce.
- **Outputs**: plan, validate, apply: a findings comment (no marker, so implement reads it); a category. Schema: `{category: easy|needs-human|not-a-bug|duplicate, duplicate_of?, findings}`.
- **Labels moved**: `easy` → `ready` (month 1; after the throttle opens, `agent:implement`); `needs-human` → `needs-a-human`; `duplicate` → closed `state_reason=duplicate`; `not-a-bug` → `needs-a-human` with findings.
- **No double work**: repository-wide group `explore`; batch of every open `agent:explore` issue.
- **Human re-entry**: `ready` / `needs-a-human`; the owner labels next.
- **Loop cap**: 2 explore runs per issue (marker count).
- **Needs first**: implement's first month measured (stop rule).

### Fork-PR review

- **Trigger**: label `agent:review` on a PR from a fork, applied by the owner (`pull_request_target: labeled`, job `if` on head repo ≠ this repo).
- **Inputs**: workflow and checkout from the base branch only; diff and changed files' contents fetched through the API into input files; `docs/standards.md`.
- **Outputs**: comment-only review posted by a later step with the App token after a gitleaks scan of the text; no fixes, no push. Schema as review, without commits.
- **Labels moved**: `agent:review` → `agent:in-progress` → none; failure `agent:blocked`.
- **No double work**: group `review-<pr>`; head SHA recorded at start, nothing posted if the PR moved.
- **Human re-entry**: the owner re-applies `agent:review`.
- **Loop cap**: 3 per PR (marker count).
- **Needs first**: trust, in-repo review proven. Agent step runs with no tools.

### Decompose and queue

- **Trigger**: label `agent:implement-spec` on a spec issue (owner); the queue on cron `*/15` plus `workflow_dispatch`.
- **Inputs**: the spec issue; for the queue, issue bodies with `Part of #<spec>`, `Position`, `Depends on`, `Shape` lines.
- **Outputs**: decompose files up to 12 issues once per spec; the queue claims the next frontier issue (all dependencies closed) by label and runs implement on it; a last job dispatches itself while work remains.
- **Labels moved**: spec `agent:implement-spec` stays while the queue runs; `chain:<n>` incremented per build; children `agent:queued` → `agent:in-progress` → none, failed child `agent:blocked` and the queue moves on.
- **No double work**: repository-wide group `queue`; claim label on the child before building; decompose refuses when `spec:<n>` children exist.
- **Human re-entry**: `needs-a-human` on the spec at the chain cap or when drained with blocked children.
- **Loop cap**: `chain:<n>` up to 12 per spec; then the trigger comes off and `needs-a-human` goes on.
- **Needs first**: implement proven past the stop rule; sweep of stuck claims; a watch on the cron.

### Retro

- **Trigger**: `pull_request: closed` with `merged == true`, PR author the App, PR not labelled `factory:retro` (so retro never retros itself). Month 1: every such PR; then 1 in 5 by PR number (decided).
- **Inputs**: the PR, its issue, its review verdicts, run transcripts (artifacts).
- **Outputs**: a PR (labelled `factory:retro`) changing `docs/standards.md`, `AGENTS.md` or the checks-to-build list; hand-off `agent:review`.
- **Labels moved**: none on the source PR; new PR gets `factory:retro` and `agent:review`.
- **No double work**: group `retro`; one retro per source PR, recorded by a marker comment on it.
- **Human re-entry**: the owner reviews the retro PR.
- **Loop cap**: 1 retro per merged PR; retro PRs excluded.
- **Needs first**: implement and review running; protected paths enforced (retro may edit `docs/standards.md` and `AGENTS.md`, never `.github/`).

Considered and not chosen: rework (review applies its own fixes), ratchet (no ratchet list exists), fix-the-factory, architecture, feedback button and monitor as ticket sources (off).

## 6. Trust

1. **Who may start a run**: the owner only, GitHub user id `4105189` (seen), held in repository variable `FACTORY_TRUSTED_IDS`; each run compares `github.event.sender.id` against it before any other step. One exception, implement's hand-off: the App's bot (`FACTORY_APP_BOT_ID`, `366513017`) may label `agent:review` on a PR it opened (decided, #30).
2. **Who applied the trigger**: label triggers carry `sender` in the event. Retro: `merged_by.id` in the group and PR author the App. Queue (cron): no sender; the run reads the spec's timeline and requires the `agent:implement-spec` labeled event's actor id to be in the group.
3. **Whose text reaches the agent**: issue body and title (approved by the trusted label as of the label time); comments only with `author_association` OWNER, MEMBER or COLLABORATOR and without the `<!-- factory:` marker. All text travels as input files and `env:`, never through `${{ }}` inside `run:`.
4. **Outsider edits after the trigger**: read the latest trigger `LabeledEvent`, the body's `userContentEdits` and the title's `RenamedTitleEvent`s (one GraphQL query, every run: no `updated_at` pre-check (decided, #28)); an edit or rename after the label by an id outside the group removes the trigger, comments, and labels `needs-a-human`. No label event found, or more than 100 body edits: the run is refused or fails rather than judge on part of the history (decided, #28).
5. **Writing identity**: the GitHub App. It cannot approve: review code posts only `event: COMMENT` (closed enum), and the ruleset gains `require_last_push_approval: true` so the App's push needs a different approver (read). If step 9's proof shows it does not stop the App's approval, the code-only stop stands and is a known limit (decided). It cannot merge: no step calls merge, auto-merge stays off, and the App is not a bypass actor (bypass list holds only the admin role, seen).
6. **Tokens**: the App token is minted in, and lives only in, plain steps (push, PR, comment, label). The model token `CLAUDE_CODE_OAUTH_TOKEN` is only on agent steps. Environment surviving into the agent step: the model token, `HOME`, `PATH`, `DOTNET_*`, `NUGET_PACKAGES`; no `GH_TOKEN`, no `GITHUB_TOKEN`. Every checkout uses `persist-credentials: false`. Job `permissions: contents: read`; jobs with no checkout `permissions: {}`. Exception: a job whose gate reads the issue author and text with `GITHUB_TOKEN` also gets `issues: read` (the agent-step test job, #27).
7. **Agent-written files read by token steps**: `output.json` (schema-validated, values used as data), `findings.md` and `verdict.md` (posted with `--body-file`), commits (path-checked). Issue number, PR number, branch, base and head SHA are recomputed from the event and API, never taken from agent files.
8. **Protected paths**: `.github/**`, `.githooks/**`, `scripts/check*.sh`, `scripts/ratchets/**`, `Directory.Build.targets`, `.gitleaksignore`, `docs/factory/**`, `scripts/factory/**` (the decision seam: a run must not rewrite its own rules; added 2026-12-08, #26). A plain step (`scripts/factory/guard.ts paths <base>`) runs `git diff --name-only --no-renames <base>..HEAD` before every push and refuses the push on any match; `--no-renames` so a file moved out of a protected folder is listed under its old path. The agent step also fails on such commits, before any push (decided, #28): the live proof of the plain step needs a commit planted after the agent step. No second stop from GitHub: push rulesets are refused on this repository (public, personal; seen 2026-12-08, #28), so `guard.ts paths` is the only one (known limit).
9. **Network from the agent step**: unrestricted on GitHub-hosted runners (known limit); restore and `postgres:17` pull happen in plain steps before the agent so it rarely needs the network. Fork-PR review agent: no tools at all.
10. **Who may start the orchestrator**: `workflow_dispatch` and labels need write access, held by the owner only (seen); cron runs as the repository.
11. **Watching the orchestration**: a daily sweep workflow clears stuck `agent:in-progress` claims older than 90 min with no running run, and opens or comments on one `factory:alarm` issue when a factory workflow failed or the queue cron has not run for 24 h. GitHub's email on schedule disable is the backstop (read).
12. **Public repository and forks**: public (seen). Fork PRs never run on `pull_request` with secrets; they get only the fork-PR review design (§5), started by the owner's label.

Existing factory: `claude.yml` is gated to `author_association` OWNER/MEMBER/COLLABORATOR (step 5) and, in a `gate` job before the Claude job, `sender.id` in the group (step 14, #28; owner comment ran gate then Claude in run 48113316390, Claude's own reply skipped both); kept as the owner's interactive helper.

Known limits:

- Agent and token steps share one virtual machine; keeping the token off the agent step is tidiness, not a wall.
- The agent step has open network egress.
- Protected paths have one stop, the factory's own `guard.ts paths` before a push: GitHub offers no push ruleset on a public personal repository (§8).
- Concurrency groups queue but GitHub keeps one pending run per group: a third trigger on the same issue while one run is going replaces the pending second (read, GitHub Docs). Only the running run is never cancelled.
- The model credential is the owner's personal subscription: factory runs share its limits, and a leak exposes the owner's account.
- One trusted person is both the only labeller and the only approver; no second human review.
- Copilot code review in the ruleset is outside the factory's control.
- The App's Pull requests permission can approve. `require_last_push_approval` discounts its approval when the App made the last push (seen, #29); on a PR whose last push is someone else's, only the review code's closed `COMMENT` enum stops it.
- The outsider for proofs is the owner's free machine account (§8); a hand-typed proof comment is a grey area of the Terms' "automated tasks" wording.
- An outsider's issue text, once the owner labels it, reaches a full-tool agent as of the label time; the owner's label is the only screen.

## 7. Build order

Each step is one or more tickets with a checkable done-when. Admin steps need the repository admin: the owner (`ormikopo1988`).

**Branch strategy (decided, revised 2026-12-08).** Every step is built on `main`, one PR per ticket. Steps 1 to 10 first ran on a long-lived `factory` branch meant to be mirrored into a trial repository as its default branch (GitHub runs issue, label, comment and schedule workflows only from the default branch (read)); the owner dropped that on 2026-12-08: `factory` was merged into `main` by #67 and deleted, and no trial repository is used. Why: one repository, one App installation, one ruleset, no mirror. The cost is accepted: half-built factory workflows sit on public `main` (inert without a trusted label), a buggy run writes to this repository (never merges, never touches `.github/`), and proofs (planted PRs, outsider comments) stay in this repository's history. So every factory workflow carries the `sender.id` check against `FACTORY_TRUSTED_IDS` from its first commit, not from step 14.

1. **Dummy secret out.** Replace the value at `src/NetCoreAngularApp.Template.AppHost/appsettings.json:13` with an obvious placeholder (`InstrumentationKey=00000000-0000-0000-0000-000000000000`), add the gitleaks fingerprint for commit `6970200` to `.gitleaksignore`. Done when the gitleaks container scan of full history reports 0 leaks.
2. **Green main.** Bump Aspire, Microsoft.OpenApi, and whatever brings in MessagePack and SSH.NET, past every advisory in §2 row Install, in `Directory.Packages.props`, with no audit suppression; switch `azure-dev.yml` to `workflow_dispatch` only until Azure deploys are needed again (decided), so pushes to `main` stop failing. Done when `dotnet restore`, `dotnet build -c Release` and `dotnet test` succeed in a fresh clone and a PR's `Build` run is green on Linux.
3. **Format, lint and a clean tree.** Add `.gitattributes` for C# line endings and apply one formatting pass so `dotnet format --verify-no-changes` passes; add Prettier and angular-eslint to the client with check-mode scripts and a `test:ci` script; stop the build rewriting `package-lock.json`; run all of it in `build.yml`. Done when each passes in a fresh clone and the tree is clean after build and tests.
4. **Baseline.** Write `docs/factory/baseline.md` with today's numbers (§1) and the stop rule; one line per factory PR is appended there during month 1.
5. **Gate the existing trigger.** Change `claude.yml`'s job `if` to require `author_association` OWNER/MEMBER/COLLABORATOR; the `sender.id` check against `FACTORY_TRUSTED_IDS` is added in step 14, after step 10 creates the variable. Done when a comment `@claude` from the owner's second account is skipped.
6. **Standards and steering.** Create `docs/standards.md` seeded with §4's rules and a checks-to-build list; extend `AGENTS.md`: point at the standards file, list the checks in order with their durations, documents to leave alone, a symptom table.
7. **Umbrella and hook.** `scripts/check.sh` with ids, `--list`, `--quick`, failures-only output, a fix line per failure, and a final clean-tree check; `.githooks/pre-commit`; an MSBuild target in `Directory.Build.targets` that sets `core.hooksPath` on restore outside CI. Done when each planted violation in §4's proofs fails, and the hook resolves through `git rev-parse --git-path hooks`.
8. **Brakes implement and review need.** File-size check; `.config/dotnet-tools.json` with `dotnet-ef` at the EF runtime version; EF pending-model-changes check; NetArchTest architecture test project; gitleaks in the umbrella. Each proven by its planted violation.
9. **Required PR check** (admin). `build.yml` calls `scripts/check.sh` and gitleaks; drop its `paths-ignore`; this repository's ruleset 8843559 requires the check and `require_last_push_approval: true`. Done when a planted-violation PR here cannot merge.
10. **Platform set-up** (admin). `docs/factory/setup.md`, followed by the owner: create the GitHub App with §3's permissions, install on this repository, secrets `FACTORY_APP_ID` and `FACTORY_APP_PRIVATE_KEY`, variable `FACTORY_TRUSTED_IDS=4105189`, trigger labels `agent:review`, `agent:implement`, `agent:explore`, `agent:implement-spec`, `agent:tracer` created by hand; confirm "Allow GitHub Actions to create and approve pull requests" stays off; create the owner's second GitHub account (outsider for proofs; a free machine account, see §8) (decided). Guide: [`setup.md`](setup.md).
11. **Decision seam.** The factory's decisions (who triggered, claim or skip, loop cap reached, which labels to move, which paths are protected) as pure functions in one small script with tests: an event and tracker snapshot in, a list of actions out. A thin client carries out the actions with the App token.
12. **Tracer.** Workflow on `agent:tracer`: trusted-sender check, claim (`agent:in-progress`), status comment with marker and run link, release in an `always()` step. No agent. Done on a test issue the owner wrote; scaffolding, removed when review lands. Removed 2026-12-09 (#29), after the review proofs: the workflow, `tracer.ts` and the `agent:tracer` label; `decisions.ts` and `github.ts` stay.
13. **Agent step.** A composite action: setup .NET and Node, `npm ci`, `dotnet restore`, pull `postgres:17`, install the pinned Claude Code CLI, prompt from input files, transcript artifact, structured answer validated by schema with two retries, fail on no commit or dirty tree. Run on the owner's test issue; record its duration and set `timeout-minutes`.
14. **Trust.** `sender.id` check in `claude.yml` and every factory workflow, comment filter, outsider-edit check, protected-path refusal before push, concurrency groups, ignore-groups for state labels; each tested through the seam.
15. **Review task** (in-repo PRs). Proven on a PR the owner opened with a planted standards violation: the verdict cites the rule, a fix commit lands through the hook, the PR goes ready. Done 2026-12-09 (#29, #82): draft test PR #84 (based on the review branch, `Closes #83`) planted `DateTime.UtcNow` in `WeatherForecastService`. Run 48180392029 (4 min) claimed it, the agent committed `deceebb` (`TimeProvider` injected, an integration test for past forecasts; through the hook, no `--no-verify` in the transcript), the App pushed it after `guard.ts paths`, and one `COMMENTED` review gave verdict pass citing "Inject the clock" in the Standards section, the findings and an inline comment on the changed line; #84 then went ready. Runs 48181315010 and 48181576702 were runs 2 and 3 of 3; the 4th label, run 48181921160, ended on `needs-a-human` with the cap comment and no agent. Every App label event started a skipped run. Finding: each verdict called the pushed fix commit "local and not pushed" (the agent cannot see the push step); the prompt now says the workflow pushes before the verdict posts (`16939c4`).
16. **Implement task** (first useful run). Proven on 1 issue the owner wrote: draft PR by the App, `Closes #n`, review chained, owner approves and merges.
17. **Measure after month 1** against §1; apply the stop rule before step 21.
18. **Sweep, failure notice, watch** (§6 answer 11).
19. **Local loop.** `scripts/factory/local-agent.sh`: the agent step in a container with the repository copied in, no git remote, no GitHub credential, only the model token.
20. **Remaining brakes.** Every-unit-has-tests check, tree-clean failure message, Stryker.NET on the diff feeding review, `@lavamoat/allow-scripts` for npm, first incident-born lint rule, start-command document, a tracker document `docs/factory/tracker.md` (the `gh` commands for issues, labels and comments), decision records restored under `docs/adr/` with an index, `.claude/skills/` pinned by hash with a check.
21. **Explore task** (label only, ends on `ready`).
22. **Fork-PR review** (`pull_request_target`, no-tools agent, comment-only, head-SHA check). Proven on a PR from a fork the owner creates under a second account.
23. **Decompose and queue** with the `chain:<n>` counter and the cron watch.
24. **Retro** on merged factory PRs, excluding `factory:retro` PRs.
25. **Demonstrations** in this repository: each task run live with no human action between trigger and result, including a refused outsider label/comment, an outsider edit after the trigger, a failed run retried by re-labelling, and a protected-path push refused. A result that differs from this spec is a finding, fixed with a test through the seam.

26. **Publish to `main`**: dropped 2026-12-08 with the branch strategy; `factory` merged into `main` early (#67). The smoke run it held (one `agent:review` on a test PR, one `agent:implement` on a test issue) is steps 15 and 16's proof.

## 8. Open points

| Point | What settles it | Owner | Status |
| --- | --- | --- | --- |
| `Build` is red on Linux today from the Aspire/MessagePack advisories | A PR's `Build` run before step 2 | Owner | Open (hypothesis) |
| The GitHub App path works: token minting, `[bot]` authorship, its pushes start workflows | Steps 10 and 12 | Owner | Partly closed 2026-12-08 (#26): tracer run on #71 minted an Issues-only token (`actions/create-github-app-token` v3, `client-id`), comments authored by `ormikopo1988-factory[bot]`, installation permissions equal setup.md §1; the App's `agent:in-progress` label started a (skipped) tracer run, so the App's writes start workflows. #28 tracer run 48112921628 on test issue #80: the App token reads the issue's edit history over GraphQL (claim went through, the owner's pre-label edit did not refuse it). Open: an App push starting `build.yml` (step 16) |
| `require_last_push_approval` stops the App's own approval counting | Step 9: App posts an approval on a test PR; merge stays blocked | Owner | Closed 2026-12-09 (#29): yes. `require_last_push_approval: true` set on ruleset 8843559 2026-12-08 (#62). Test PR #84, retargeted to `main` with the App's fix push `deceebb` as its last push, Build green and threads resolved: the owner posted an APPROVE with the App token from a local one-off command (review 6251455864, `ormikopo1988-factory[bot]`, `APPROVED` on `deceebb`); the PR stayed `reviewDecision: REVIEW_REQUIRED`, `mergeStateStatus: BLOCKED`. No approve-capable code entered the repository; the review code's closed `COMMENT` enum stays as a second stop |
| Claude Code CLI runs headless in Actions on the subscription OAuth token, and the pinned version's JSON output supports the two-pass structured answer | Step 13 | Owner | Closed 2026-12-08 (#27): CLI 2.1.337 (native `@anthropic-ai/claude-code-linux-x64`, installed with `--ignore-scripts`) ran headless on `CLAUDE_CODE_OAUTH_TOKEN` in run 48098190250 on test issue #75. Work pass (`-p --output-format stream-json`): 4 turns, 6 s, one commit changing only `README.md`, clean tree. Answer pass (`--resume --tools "" --output-format json`): valid on the first try. Drill run 48098557873 (unsatisfiable schema): 3 invalid answers, run red, transcript uploaded. Finding: on that one-line task the agent skipped prompt rule 1 (read `AGENTS.md` first) |
| Subscription usage limits hold under factory load alongside the owner's own use | Month 1 runs; record throttling events in `baseline.md` | Owner | Open; fallback decided: API key with spend cap |
| Runner size, 6 h job limit, 20 concurrent jobs | Step 13's timed run | Owner | Partly closed 2026-12-08 (#27): `ubuntu-latest` ran the agent-step test job in 53 s (setup 36 s: `npm ci` 11 s, restore 14 s, `postgres:17` pull 5 s, CLI install 4 s; agent 10 s). `factory-agent-step.yml` now sets `timeout-minutes: 15`; implement keeps 60 until its first real run is timed (step 16). Open: 20 concurrent jobs (step 23) |
| Schedules disabled after 60 days of inactivity in a public repository | Step 18's watch; GitHub's notice | Owner | Open (read) |
| Fork-PR review design (`pull_request_target`, API-fetched diff, no-tools agent) | Step 22 with a second account | Owner | Open (read) |
| A push ruleset can protect `.github/**` etc. on a public personal repository | Step 14: try a push ruleset here | Owner | Closed 2026-12-08 (#28): no. Creating a `target: push` ruleset with `file_path_restriction` on the protected paths returned HTTP 422 "Source public repos cannot have push rules", "Source only org-owned repos can have push rules" |
| `dotnet ef migrations has-pending-model-changes` exists in EF 10 tooling | Step 8 planted violation | Owner | Closed 2026-12-08 (#22): `dotnet-ef` 10.0.8 has it; a planted entity property without a migration fails `ef-pending` |
| NetArchTest.Rules behaves as described for this stack | Step 8 planted violation | Owner | Closed 2026-12-08 (#23): NetArchTest.Rules 1.3.2 on .NET 10; a Persistence-namespaced type compiled inside Application fails `arch` |
| `@lavamoat/allow-scripts`, Stryker.NET `--since`, `gitleaks-action` behave as described for this stack | Their steps' planted violations | Owner | Open (read) |
| Removing `paths-ignore` is required so the required check is never missing on README-only PRs | Step 9: a README-only PR | Owner | Closed 2026-12-08 (#62): ruleset 8843559 requires `Build code, run tests and analyze codebase` (GitHub Actions only); README-only PR #69 got it (green, required); planted using-order PR #68 failed `format` and was blocked |
| Native sub-issues and dependencies could mirror the queue's body lines | Step 23 | Owner | Open (read) |
| Job output size limit forces plans through artifacts | Step 21 or 23 | Owner | Open (read) |
| Model spend per month against runs (subscription, so measured as usage) | Month 1 | Owner | Open |
| Trial repository private with a ruleset | GitHub Docs: rulesets on private repositories of a personal account need Pro; Free has them on public repositories only (read) | Owner | Closed 2026-12-08 (#25): no trial repository (branch strategy, §7); this repository is public, so its ruleset works on Free |
| Second GitHub account for outsider proofs | GitHub Terms B.3: one free personal account per person, plus one free machine account for automated tasks (read) | Owner | Closed 2026-12-08 (#25): the outsider is a machine account, used only for factory proofs (decided); hand-typed proof comments are a grey area, known limit |
