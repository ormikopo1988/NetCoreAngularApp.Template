# Verification tooling

- **Build:** `dotnet build NetCoreAngularApp.Template.sln`; client `npm run build`. Debug (Release runs `dotnet format`).
- **Lint:** `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes`; client `npm run format:check`, `npm run lint`.
- **Type-check:** builds.
- **Unit tests:** `dotnet test --project tests/NetCoreAngularApp.Template.<Domain|Application|Api>.Tests.Unit` - xUnit v3 (MTP); client `npm run test:ci` (in `src/NetCoreAngularApp.Template.Client`).
- **Integration tests:** `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` - Testcontainers `postgres:17`, `appsettings.json`; no per-test override; no HTTP.
- **E2E tests:** none.
- **Single test:** `dotnet test --project <project> --filter-class "*Name"`; zero matches -> exit 8. Client: `npm run test:ci -- --include src/app/<name>.spec.ts`.
- **Baselines (dated):** 2026-09-19: Domain 21, Application 13, Api 6, Integration 2, client 2.

**Test layout:** `tests/NetCoreAngularApp.Template.<Layer>.Tests.<Tier>`; client specs beside source.

## Definition of green

| Touched | Per task | Per phase | Per PR |
|---|---|---|---|
| Domain, Api, Infrastructure | Single test | that layer's unit (Infrastructure: Api unit) | every check above |
| Application | Single test | Application unit, Integration | same |
| Persistence, Migrations | Single test | Integration | same |
| Client | lint, Single test | lint, test:ci, build | same |
| `*.md` only | none - say so in the PR | same | same |
