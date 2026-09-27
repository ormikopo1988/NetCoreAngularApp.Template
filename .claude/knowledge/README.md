# Project Knowledge - the ADLC concept contract

**Owner:** Orestis-Ierotheos Meikopoulos
**Kit schema:** 6.14.0
**Decision log:** this file - the Adoption decisions, Gap fixes, Refresh and Open gaps sections below.
**Overlays:** none

## Adoption decisions (2026-09-16, bootstrap)

- Org overlay (piraeus): skipped - GitHub repo, not Azure DevOps.
- Mode: drafted from evidence, judgments interviewed. State: as-is, target marked. Audience: this repo, concrete.
- `dotnet test` fixed first: `global.json` opts into Microsoft.Testing.Platform; `build.yml` uses `--solution`. Unproven: `dotnet-coverage collect` wrapper in CI - confirm on next PR run.
- Anti-pattern: FluentAssertions only; service catch-all, EF `DbSet` in Application, `IApplicationDbContext` substitutes are house style.
- Ticketing read + link only; isolation `branch`; ADRs default `docs/adr/`; review mode advisory; concern set large only; no DoD hooks.
- Review checkpoint: inferred lines confirmed - EF in-memory providers banned; concern rows accessibility, security/auth ADR, schema migration (observability/performance rows dropped); draft PRs; perf ledger in PR description; alert gap closes before any real deployment.
- `.claude/settings.json`: kit baseline + `dotnet format ... --verify-no-changes`, `gh issue view` allowed (Bash tool only).

## Gap fixes (2026-09-16)

- CI gates added to `build.yml`: `dotnet format --verify-no-changes`, `npm ci`, `format:check`, `lint`, `test:ci`. `.gitattributes` forces CRLF on `*.cs` (`.editorconfig` demands it; Linux CI otherwise fails 2250 ENDOFLINE).
- Client: angular-eslint + Prettier; migrated to standalone bootstrap (lint `prefer-standalone`).
- Pagination: `page >= 1`, `pageSize` 1-100 -> 400 via `Results.ValidationFailed`; AwesomeAssertions added.
- Docs: tech-stack versions replaced by pointers; `CurrentUser` stub, bootstrap, pagination, CI steps corrected. (`proxy.conf.js` exists in `src/` - earlier drift claim was wrong.)

## Refresh (2026-09-17, kit 6.4.0 -> 6.5.0)

- Approved by Orestis-Ierotheos Meikopoulos, 2026-09-17.

- Schema: `dod` Disclosure + per-skill `omit`; `workflow-overrides` per-template `omit`, Lane ceiling 5 (kit default); `verification-tooling` Baselines (dated), integration runs-on, per-phase green = per-task.
- Drift: dev proxy (`proxy.conf.js`) lists only `/api/weather-forecasts` -> added to architecture; `[ProducesResponseType]` (5d15c31) -> api-conventions; `azure-dev.yml` failed every run since 2026-04-11 (5), not "last 3".
- Judgments: CORS inert by design (no `app.UseCors()`), was recorded as active; `claude.yml` recorded as untrusted-input surface + gap.
- Sanity ticket (optional forecast `Location`): plannable from folder; only miss was the migration command -> concern-set points at root `README.md`. Max length etc. are ticket questions, not Knowledge.
- Baselines re-run: Domain 21, Application 13, Api 6, client 2 unchanged. Integration not re-run (Docker down).

## Refresh (2026-09-19, kit 6.5.0 -> 6.8.0)

- Approved by Orestis-Ierotheos Meikopoulos, 2026-09-19.

- Schema: `Decision log:` line (this file); `Platform specifics (fill in)` / `This platform's surfaces (fill in - ...)` headings to template text; `adr` kit prose restored; glossary format line split out; concern-set Observability/Performance and Batch rows in template row shape; threat-surface CORS folded into Access control (no template field); Per task cells name the Single test form (6.6.0).
- Drift (manual edit d4cf43d, 2026-09-18): Baselines garbled ("Applicatioation 2"), Unit tests glob `*.Tests.Unit` fails ("Specify either the project, solution, directory, or test modules option"), Single test `tests/…` not runnable -> fixed; client cwd noted on Unit tests; client single-spec `--include` added; Domain/Api rows merged and Per PR = "every check above" to fit 200 words. *Kit schema* now bare `6.8.0` - the diff script compares the exact version.
- No code drift: `git diff 79f2b0b HEAD` over `src tests .github infra` empty.
- Baselines re-run 2026-09-19, all tiers incl. Integration: unchanged.

## Refresh (2026-09-27, kit 6.8.0 -> 6.14.0)

- Approved by Orestis-Ierotheos Meikopoulos, 2026-09-27.

- Schema: commands and Definition of green moved to `verification.json` (ADR 0001); stub lines and table marked `retired by kit 6.14.0`. `health-sensors.md` added. Gained fields: Sensor (seeded stubs), architecture Rules, anti-patterns Classes + Enforced by, Structural tests / Mutation (not run), Harness threshold (omit = 2 in 90), Overlays (none - piraeus skipped 2026-09-16).
- Drift: green table sent Infrastructure to Api unit; only `Application.Tests.Integration/Infrastructure` covers it -> `persistence` row. New `host` row (AppHost, ServiceDefaults, `Directory.*`) - no row before.
- Judgments (owner, 2026-09-27): per task = the layer's unit key, not `singleTest` (hooks skip `{filter}`); `npmAudit` prod-only, critical; health sensors every 30 days -> harness log.
- Harnessability promote (2026-09-27): `structuralTests` (NetArchTest) accepted -> Open gaps. Declined, lines as printed: "typeCheck (Node/TypeScript) - tsc --noEmit - config change to an installed tool"; "depScan (.NET + Node/TypeScript) - dotnet list package --vulnerable + npm audit - config change to an installed tool"; "coverage (.NET + Node/TypeScript) - coverlet + karma-coverage - config change to an installed tool"; "deadCode (.NET + Node/TypeScript) - IDE0051/IDE0052 as error + knip - config change to an installed tool". FluentAssertions ban stays review only.
- `.claude/settings.json`: allow added for `dotnet format whitespace`, the `npm --prefix` client scripts, `npmAudit`, prettier per file.
- Harness report demote declined (2026-09-27): "formatFile p95 11.6 s > 5 s per edit" comes from the 2026-09-21/22 trial sidecar, where `formatFile` was a `.cs` formatter on the `domain` row; today's `formatFile` is prettier on client files (1.4 s). Report merges lines by key name, not sidecar hash; trial hook logs deleted by the owner the same day, so the report starts clean.
- Proven 2026-09-27: `lintFile` (`dotnet format whitespace --folder`, 3 s) and `formatFile` (prettier, 1.4 s) red on a scratch file, green on repo files; ESLint per file 69 s -> not perFile. `npmAudit` exit 0 (prod: 7 high, 0 critical); full tree 64 (3 critical). `nugetVulnerable` exit 0, none; solution-wide scan exits 1 on the client `.esproj`. Unit baselines unchanged.

## Open gaps (owner: Orestis-Ierotheos Meikopoulos)

- Unproven until next CI run: `dotnet-coverage collect` with MTP; new CI steps on Linux runner. As of 2026-09-19 none of the ADLC branches is pushed (only `main` on origin); last CI run 2026-05-14.
- `claude.yml`: confirm `claude-code-action` rejects actors without write access, else add an `author_association` filter (logged 2026-09-17).
- No auth, no alert rules, no prod health probe, no backend perf budget, no runtime a11y audit.
- `azure-dev.yml` failing on `main` - every run since 2026-04-11 (5); logs expired.
- Add NetArchTest `structuralTests` for the Domain/Application reference rules (architecture Rules), then point their `Enforced by:` at it (logged 2026-09-27).
- `npm audit`: 7 high in prod deps, 3 critical in dev deps (2026-09-27); sensor gates prod critical only.
- Sanity ticket 2026-09-19 (real forecasts from Open-Meteo), unanswered by the folder: where outbound API clients live (architecture names no Infrastructure role; empty untracked `Infrastructure/WeatherForecasts/OpenMeteo/` hints at it); how tests stub outbound HTTP (no precedent); allowed-host rule once URL/SSRF stops being "no outbound calls". Settle at scope-change, then write back.

Copy this folder to `.claude/knowledge/` and fill each stub for your platform. The `adlc-knowledge-bootstrap` skill automates the fill: it derives the evidence-backed stubs from the repo and interviews you only on the judgments the code cannot settle. The ADLC skills consult Knowledge **by concept** (never by file path); these stubs enumerate every concept a skill may ask for, so nothing has to be reverse-engineered from the skill texts.

Rules:

- **Pointer, not truth.** Knowledge points at the live code; where they disagree, the code wins and the drift gets flagged. Keep entries short - names, paths, commands, one-line judgments; names and paths over line numbers; a doc that already says it gets a link.
- **Waive, don't delete.** A concept that doesn't apply gets `Not applicable: <why>` as its body, so a skill consulting it gets an explicit answer instead of silence.
- **One concept per file.** Add project-specific concepts as new files; don't overload these.
- **At most 200 words per stub** (the kit lint holds the templates to it; bootstrap VERIFY holds the fill). A stub is re-read on most turns of most skills - point at a doc instead of restating it.

## Four jobs - and what each does left empty

| Job | Stubs | If left empty |
|---|---|---|
| **Facts about your project** - things the plugin can't know | `verification-tooling`, `architecture`, `threat-surface`, `targets-variants`, `localization`, `ticketing`, `design-system`, `anti-patterns`, `code-conventions`, `adr`, `glossary` | No default is possible - the skill **asks you**. Works, but chatty: each fact you fill pre-answers a question the skills otherwise keep asking. |
| **Hooks** - extend behavior | `dod` | Nothing happens - no-op by design. |
| **Overrides** - replace bundled defaults | `workflow-overrides`, `concern-set` | The **bundled default** applies - the skills' own reference templates, the spec template's built-in concern list. |
| **Seeded defaults** - a generic bar plus your specifics | `testing-principles`, `observability`, `api-conventions`, `accessibility`, `performance` | The kit's generic bar (`conventions/bars/<name>.md`, one pointer line in each stub) binds as written - reasonable everywhere, tuned nowhere; fill each stub's *Platform specifics* as you learn. |

Filling is incremental, not a gate (see `ADOPTION.md` section 2): `verification-tooling` first - it's the most-consulted stub - then waive what doesn't apply and fill the rest as you learn. Note that some facts are **judgments the code can't settle** - which pattern is legacy (`architecture`), what counts as an anti-pattern - an agent exploring the codebase would mirror the dominant precedent and get these exactly wrong; they exist only here.

## The concepts

Open only the stubs whose *Consulted by* column names your skill; the rest on a hit.

| Stub | Concept | Consulted by |
|---|---|---|
| `verification-tooling.md` | build / lint / type-check / test / e2e commands; test layout | spec-to-plan, plan-to-code, quick-change, change-reviewer, debug, resolving-merge-conflicts |
| `architecture.md` | layer chain, architecture registry (modern vs legacy), base types | idea-to-spec, spec-to-plan, scope-change, quick-change, change-reviewer, explain, debug |
| `anti-patterns.md` | catalogued anti-patterns | change-reviewer |
| `design-system.md` | shared / design-system components to reuse | scope-change, spec-to-plan, change-reviewer |
| `threat-surface.md` | security surfaces to check a change against | spec-to-plan, quick-change, change-reviewer |
| `targets-variants.md` | target/variant model, build-for-all rule | scope-change, spec-to-plan, plan-to-code, quick-change |
| `concern-set.md` | cross-cutting production-readiness concern set | idea-to-spec, scope-change, change-reviewer |
| `localization.md` | localization catalog and key conventions | spec-to-plan |
| `ticketing.md` | work-item / design / attachment tooling; the integration branch; PR creation; the AI-disclosure wording | scope-change, quick-change, plan-to-code, change-reviewer |
| `dod.md` | per-step Definition-of-Done closing actions | every skill except `explain` and `red-green` (no artifact of their own); `poc` included |
| `workflow-overrides.md` | "our `<thing>`" template overrides; the isolation default; the review mode; the lane ceiling | idea-to-spec, scope-change, spec-to-plan, plan-to-code, quick-change, change-reviewer |
| `code-conventions.md` | file header, concurrency model, subsystem maps | spec-to-plan, plan-to-code, explain |
| `testing-principles.md` | what a good test looks like (sizes, state-not-interaction, doubles ladder) | spec-to-plan, plan-to-code, change-reviewer, debug |
| `observability.md` | logging/metrics/tracing/alerting bar + pre-launch gate | idea-to-spec, spec-to-plan, change-reviewer |
| `api-conventions.md` | API design defaults - error shape, additive-first, pagination, consumer contracts, compatibility policy | idea-to-spec, quick-change, spec-to-plan, change-reviewer |
| `accessibility.md` | the a11y bar for user-facing work (WCAG 2.1 AA default) | idea-to-spec, spec-to-plan, change-reviewer |
| `performance.md` | budgets + keep-or-revert protocol + attempt ledger | spec-to-plan, change-reviewer |
| `adr.md` | decision-record convention - a kit rule: every lasting user-decided fork gets one (`conventions/artifacts.md`) | spec-to-plan, change-reviewer, idea-to-spec |
| `glossary.md` | terms resolved with the user - meaning, enforcement, who, when; survives the `plans/` clear | scope-change, idea-to-spec, change-reviewer |
