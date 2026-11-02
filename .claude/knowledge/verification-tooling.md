# Verification tooling

The declared checks. Skills never guess these; an absent or ambiguous command is a gap they surface. Mirrors `build.yml`. npm runs in `src/NetCoreAngularApp.Template.Client`.

- **Build:** `dotnet build NetCoreAngularApp.Template.sln -c Release`; client `npm run build`
- **Lint:** `dotnet format NetCoreAngularApp.Template.sln --verify-no-changes --no-restore`; `npm run lint`, `npm run format:check`
- **Type-check:** in builds
- **Unit tests:** `dotnet test --project tests/NetCoreAngularApp.Template.<Domain|Application|Api>.Tests.Unit`; `npm run test:ci` - framework: xUnit v3; Karma/Jasmine
- **Integration tests:** `dotnet test --project tests/NetCoreAngularApp.Template.Application.Tests.Integration` - runs on: Docker (Testcontainers)
- **E2E tests:** Not applicable: none
- **Single test:** `dotnet test --project <test project> --filter-method "*<Name>*"`; zero matches exits 8
- **Baselines (dated):** 2026-11-02: Domain 26, Application 46, Api 8, Integration 47, client 3

**Test layout:** `tests/<Project>.Tests.<Unit|Integration>`.

## Definition of green

| Touched | Per task | Per phase | Per PR |
|---|---|---|---|
| Domain, Application, Api | owning unit project, filtered | unit projects + format | every line above |
| Infrastructure, Persistence, Migrations | Integration, filtered | + Integration | same |
| Client | `lint` + `test:ci` | + `format:check` + `build` | same |
| docs, `*.md`, pipeline yml only | none - say so in PR | same | same |
