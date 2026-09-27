# Verification tooling

**Commands:** `verification.json` beside this stub - the only source of commands and of the Definition of green rows.

**Prerequisites:** Docker for `integrationTests` (Testcontainers `postgres:17`); `npm ci` in the client for every `client*` key and `formatFile`; network for `npmAudit`, `nugetVulnerable`.

**Sensor messages:** a custom lint or structural rule written for this repo meets `conventions/bars/sensor-messages.md`.

- **Build:** `dotnet build NetCoreAngularApp.Template.sln`; client `npm run build`. Debug (Release runs `dotnet format`). retired by kit 6.14.0
- **Lint:** `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes`; client `npm run format:check`, `npm run lint`. retired by kit 6.14.0
- **Type-check:** builds. retired by kit 6.14.0
- **Unit tests:** `dotnet test --project tests/NetCoreAngularApp.Template.<Domain|Application|Api>.Tests.Unit` - xUnit v3 (MTP); client `npm run test:ci` (in `src/NetCoreAngularApp.Template.Client`). retired by kit 6.14.0
- **Integration tests:** `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` - Testcontainers `postgres:17`, `appsettings.json`; no per-test override; no HTTP. retired by kit 6.14.0
- **E2E tests:** none. retired by kit 6.14.0
- **Single test:** `dotnet test --project <project> --filter-class "*Name"`; zero matches -> exit 8. Client: `npm run test:ci -- --include src/app/<name>.spec.ts`. retired by kit 6.14.0
- **Baselines (dated):** 2026-09-27: Domain 21, Application 13, Api 6 (unchanged); Integration 2, client 2 as of 2026-09-19.
- **Structural tests:** not run - no architecture tests; layer rules held by project references (`architecture.md`).
- **Mutation:** not run - no Stryker config.

**Test layout:** `tests/NetCoreAngularApp.Template.<Layer>.Tests.<Tier>`; client specs beside source. Infrastructure is covered by Integration only.

## Definition of green

`singleTest` zero matches exits 8 - not green. Type-check is inside `build`/`clientBuild`; no E2E tier. Docs-only: no check, stated in the PR.

retired by kit 6.14.0

| Touched | Per task | Per phase | Per PR |
|---|---|---|---|
| Domain, Api, Infrastructure | Single test | that layer's unit (Infrastructure: Api unit) | every check above |
| Application | Single test | Application unit, Integration | same |
| Persistence, Migrations | Single test | Integration | same |
| Client | lint, Single test | lint, test:ci, build | same |
| `*.md` only | none - say so in the PR | same | same |
