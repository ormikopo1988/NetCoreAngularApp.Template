# Verification tooling

Run from repo root; client commands in `src/NetCoreAngularApp.Template.Client`. All run in CI (`build.yml`).

- **Build:** `dotnet build NetCoreAngularApp.Template.sln`; client `npm run build`. Don't check in Release locally - it runs `dotnet format` and rewrites files.
- **Lint:** `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes`; client `npm run format:check` + `npm run lint`. All -> exit 0.
- **Type-check:** covered by builds.
- **Unit tests:** `dotnet test --project tests/NetCoreAngularApp.Template.<Domain|Application|Api>.Tests.Unit` (xUnit v3, Microsoft.Testing.Platform); client `npm run test:ci` (Karma, ChromeHeadless).
- **Integration tests:** `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` - needs Docker (Testcontainers `postgres:17`); service-level, no HTTP.
- **All:** `dotnet test --solution NetCoreAngularApp.Template.sln`
- **E2E tests:** none.
- **Single test:** `dotnet test --project <proj> --filter-method "*Name"`; zero matches -> exit 8.
- **Baselines (2026-09-16):** Domain 21, Application 13, Api 6, Integration 2, client 2.

**Test layout:** `tests/`, one project per layer+tier; client `*.spec.ts` beside source.

## Definition of green

Per PR: every check above. Per task:

- Domain -> build + Domain unit
- Application -> build + Application unit + Integration
- Persistence, Migrations -> build + Integration
- Api, Infrastructure -> build + Api unit
- Client -> lint + test:ci + build
- `*.md` only -> no check
