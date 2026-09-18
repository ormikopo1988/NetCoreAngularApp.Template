# Verification tooling

- **Build:** `dotnet build NetCoreAngularApp.Template.sln`; client `npm run build`. Debug only (Release runs `dotnet format`).
- **Lint:** `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes`; client `npm run format:check`, `npm run lint`.
- **Type-check:** builds.
- **Unit tests:** `dotnet test --project tests/NetCoreAngularApp.Template.*.Tests.Unit` - xUnit v3 (MTP); client `npm run test:ci`.
- **Integration tests:** `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` - Testcontainers `postgres:17` (Docker), `appsettings.json`; no per-test override; no HTTP.
- **E2E tests:** none.
- **Single test:** `dotnet test --project tests/… --filter-class "*Name"`; zero matches -> exit 8.
- **Baselines (dated):** 2026-09-17: Domain 21, Applicatioation 2.

**Test layout:** `tests/`, one project per layer+tier; client specs beside source.

## Definition of green

| Touched | Per task | Per phase | Per PR |
|---|---|---|---|
| Domain | Single test | Domain unit | `dotnet test --solution NetCoreAngularApp.Template.sln`, lint, client |
| Application | Single test | Application unit, Integration | same |
| Persistence, Migrations | Single test | Integration | same |
| Api, Infrastructure | Single test | Api unit | same |
| Client | lint, touched spec | lint, test:ci, build | same |
| `*.md` only | none | same | same |