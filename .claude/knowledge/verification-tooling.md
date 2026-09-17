# Verification tooling

From root; client in `src/NetCoreAngularApp.Template.Client`. CI: `build.yml`.

- **Build:** `dotnet build NetCoreAngularApp.Template.sln`; client `npm run build`. Never Release locally (runs `dotnet format`).
- **Lint:** `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes`; client `npm run format:check`, `npm run lint`. Exit 0.
- **Type-check:** builds.
- **Unit tests:** `dotnet test --project tests/NetCoreAngularApp.Template.<Domain|Application|Api>.Tests.Unit` - framework: xUnit v3 (MTP); client `npm run test:ci` (Karma).
- **Integration tests:** `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` - runs on: project `appsettings.json` + Testcontainers `postgres:17` (needs Docker); no per-test override; no HTTP.
- **All:** `dotnet test --solution NetCoreAngularApp.Template.sln`
- **E2E tests:** none.
- **Single test:** `dotnet test --project <proj> --filter-method "*Name"`; zero matches -> exit 8.
- **Baselines (dated):** 2026-09-17 - Domain 21, Application 13, Api 6, client 2; Integration 2 (2026-09-16).

**Test layout:** `tests/`, one project per layer+tier; client `*.spec.ts` beside source.

## Definition of green

Per PR: every check above. Per task and per phase:

| Touched | Checks |
|---|---|
| Domain | build, Domain unit |
| Application | build, Application unit, Integration |
| Persistence, Migrations | build, Integration |
| Api, Infrastructure | build, Api unit |
| Client | lint, test:ci, build |
| `*.md` only | none, stated in PR |
