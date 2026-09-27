# Replace FluentAssertions with AwesomeAssertions in Domain.Tests.Unit - Quick Change
**Ticket:** -  -  **Branch:** feature/domain-tests-awesomeassertions off try/kit-6.14  -  **Tree:** C:\Users\ormik\source\repos\NetCoreAngularApp.Template  -  **Built by:** quick-change@3.5.0  -  **Model:** claude-opus-5-5  -  **Approved:** Orestis-Ierotheos Meikopoulos - 2026-09-27  -  **Updated:** 2026-09-27

## The ask (sourced)
Ad-hoc (user, 2026-09-27): replace FluentAssertions with AwesomeAssertions in `tests/NetCoreAngularApp.Template.Domain.Tests.Unit`.

## Eligibility evidence - the lane-entry proof
*(Any "no" -> escalate. Re-checked against the final diff at GATE.)*

| Criterion | Holds? | Evidence |
|---|---|---|
| No DB schema / migration touched | yes | blast radius = 1 test csproj + 2 test files; none under Persistence/Migrations |
| No consumed contract changed | yes | test-only project, `IsPackable=false` (`Domain.Tests.Unit.csproj:4`); no `ProjectReference` to it (grep `Domain.Tests.Unit` in `*.csproj`: none) |
| No security-sensitive surface | yes | blast-radius files against `threat-surface.md:7-13`: none matched |
| No dependency added or bumped | yes (owner ruling, F5) | `Domain.Tests.Unit.csproj:12` now references `AwesomeAssertions`, already pinned (`Directory.Packages.props:7`, 9.6.0) and consumed (`Application.Tests.Unit.csproj:12`); `Directory.Packages.props` unchanged. Fail-closed read was "no" - see F5 |
| No shared multi-target code | yes | single test project, one target |
| No open business question | yes | direction set by `anti-patterns.md:7` "migrate existing tests opportunistically" |
| Blast radius within the lane ceiling, single phase | yes | ceiling 5 (`workflow-overrides.md:27`); files: `Domain.Tests.Unit.csproj:12`, `Common/ResultsTests.cs:2`, `Entities/WeatherForecastTests.cs:1`; consumers: none |
| Every HOW decision settled | yes | precedent `Application.Tests.Unit/Common/Models/BasePaginationQueryTests.cs:1` (`using AwesomeAssertions;`) and `Application.Tests.Unit.csproj:12` (reference placement); assertions used: `Be`/`BeTrue`/`BeFalse`/`BeNull`/`NotBeNull`/`BeSameAs` - same API in the fork |

## Facts
- F1: AwesomeAssertions 9.6.0 centrally pinned. (`fact - Directory.Packages.props:7`)
- F2: FluentAssertions 8.11.0 stays pinned; still used by Api.Tests.Unit, Application.Tests.Unit, Application.Tests.Integration. (`fact - Directory.Packages.props:12`)
- F3: Base is `try/kit-6.14`, not `main`: `main` lacks the AwesomeAssertions pin (`main:Directory.Packages.props` has only FluentAssertions 8.10.0) and `.claude/knowledge/`; basing on `main` would need a real package add. (`fact - git diff --stat try/kit-6.14 on main`)
- F4: Domain green row: per task/phase `domainUnitTests`; build-for-all `build` + `lint`. (`fact - verification.json green[domain]`)
- F5: Adding a reference to an already-pinned, already-consumed package is not "adds a dependency" for this change. (`resolved Q - Orestis-Ierotheos Meikopoulos - 2026-09-27`)

## Tasks
### Task 1: Swap assertion library in Domain.Tests.Unit
**Files:** `tests/NetCoreAngularApp.Template.Domain.Tests.Unit/NetCoreAngularApp.Template.Domain.Tests.Unit.csproj`, `Common/ResultsTests.cs`, `Entities/WeatherForecastTests.cs`  -  **Why:** FluentAssertions 8.x Xceed commercial license (`anti-patterns.md:7`)
- `PackageReference FluentAssertions` -> `AwesomeAssertions`, `Domain.Tests.Unit.csproj:12`
- `using FluentAssertions;` -> `using AwesomeAssertions;`, `Common/ResultsTests.cs:2`, `Entities/WeatherForecastTests.cs:1`
- [x] Verify: ran `dotnet test --project tests/NetCoreAngularApp.Template.Domain.Tests.Unit` -> got `Passed! total: 26, failed: 0` (baseline before edit: 26 passed) - `evidence/domain-unit.txt`

## Final verification
- [x] ran `dotnet build NetCoreAngularApp.Template.sln` -> got exit 0, `0 Error(s)`, 1 warning (ASPIRE010, pre-existing, AppHost) - `evidence/build.txt`
- [x] ran `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes` -> got exit 0 - `evidence/lint.txt`
- Not run: `applicationUnitTests`, `apiUnitTests`, `integrationTests`, client checks - no project references Domain.Tests.Unit; left to the per-PR run.

## Summary
Domain.Tests.Unit moved from FluentAssertions to AwesomeAssertions: one package reference, two `using` lines. No assertion code changed. 26/26 green before and after. Escalated at CLASSIFY on the dependency criterion; owner ruled it in-lane (F5). Branch based on `try/kit-6.14` (F3).

NOTICED, NOT TOUCHING:
- `verification-tooling.md:16` baseline says Domain 21; actual 26.
- FluentAssertions still in Api.Tests.Unit, Application.Tests.Unit, Application.Tests.Integration; `Directory.Packages.props:12` pin removable once all migrate.
- Most `verification-tooling.md` lines marked "retired by kit 6.14.0"; `verification.json` is the live source.
