# PR - Replace FluentAssertions with AwesomeAssertions in Domain.Tests.Unit
**Branch:** `feature/domain-tests-awesomeassertions`  -  **Base:** `try/kit-6.14`  -  **Work item:** none exists
**Title:** `test: replace FluentAssertions with AwesomeAssertions in Domain unit tests`
**AI-assisted:** sdlc-build-adlc/quick-change@3.5.0; reviewed by Orestis-Ierotheos Meikopoulos

## Summary
- Domain.Tests.Unit now references `AwesomeAssertions` (already pinned 9.6.0) instead of `FluentAssertions` (8.x, Xceed commercial license).
- Two `using` lines swapped; no assertion code changed. 26/26 green before and after.

## Affected Areas
- Tests only: `tests/NetCoreAngularApp.Template.Domain.Tests.Unit`. No production code, no package version change.

## Key Decisions
- Follows `anti-patterns.md:7` ("migrate existing tests opportunistically") and precedent `Application.Tests.Unit.csproj:12`.
- Based on `try/kit-6.14`: `main` lacks the AwesomeAssertions pin (CHANGE.md F3).

## Files Changed
| File | Change |
|---|---|
| `tests/NetCoreAngularApp.Template.Domain.Tests.Unit/NetCoreAngularApp.Template.Domain.Tests.Unit.csproj` | `FluentAssertions` -> `AwesomeAssertions` package reference |
| `tests/NetCoreAngularApp.Template.Domain.Tests.Unit/Common/ResultsTests.cs` | `using` swap |
| `tests/NetCoreAngularApp.Template.Domain.Tests.Unit/Entities/WeatherForecastTests.cs` | `using` swap |

## Artifacts
- `plans/domain-tests-awesomeassertions/CHANGE.md`, `evidence/` (domain-unit, build, lint)

## Notes
Scope: lane. Tree: `C:\Users\ormik\source\repos\NetCoreAngularApp.Template`, merge base `6433588` = HEAD = `try/kit-6.14` (committed layer empty; change is the working layers).

**Inventory**
| File | Status | Present in | New vs legacy | Reviewed (round) |
|---|---|---|---|---|
| `tests/.../Domain.Tests.Unit.csproj` | modified | unstaged | legacy | yes (r1) |
| `tests/.../Common/ResultsTests.cs` | modified | unstaged | legacy | yes (r1) |
| `tests/.../Entities/WeatherForecastTests.cs` | modified | unstaged | legacy | yes (r1) |
| `plans/domain-tests-awesomeassertions/**` | added | untracked | artifact | - |

**Tripwire:** dependency criterion read as not tripped - owner ruling 2026-09-27 (Orestis-Ierotheos Meikopoulos): new `PackageReference` to an already-pinned (`Directory.Packages.props:7`), already-consumed (`Application.Tests.Unit.csproj:12`) package; props untouched, no lockfile, solution package set unchanged. Deviates from `review-rubric.md` literal "whatever the record says". Other categorical surfaces: none touched.

**Verification (this tree, 2026-09-27):** `domainUnitTests` -> Passed 26/26; `build` -> exit 0, 0 errors, 1 warning ASPIRE010 (pre-existing, AppHost); `lint` -> exit 0. Not run: application/api/integration/client tiers - diff can't affect them (only the `.sln` references this project).

**Findings:** none - one cold agent (Standards + Spec, r1): FluentAssertions gone from source/csproj (bin/obj aside); assertions used (`Be`, `BeTrue`, `BeFalse`, `BeNull`, `NotBeNull`, `BeSameAs`) same API in both libraries; `using` order matches `.editorconfig:21`; csproj placement matches precedent; every changed line maps to Task 1. RESOLVE: round one clean, closed.

**Probe:** no input path in diff - test library swap only; all classes n/a.

**Security:** Dependencies - test-only (`IsPackable=false`) reference to already-pinned AwesomeAssertions 9.6.0; no new package or version in the solution graph. Other surfaces not touched.

**Concerns:** not touched - concern set scope is large work only (`concern-set.md:3`).

**Vote:** approved.

**Human validation:** signed-off - Orestis-Ierotheos Meikopoulos, 2026-09-27: ran Domain unit tests, 26 passed.

**Harness log:** no findings, nothing appended; `candidates` -> no class at the threshold (2 in 90).

**Merge readiness:** ready - validation signed off, vote approved.
