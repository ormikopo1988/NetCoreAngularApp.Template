# Cross-cutting concern set

Production-readiness concerns work must address explicitly. Scope: **large only** - small work skips the table.

- **Accessibility** (user-facing change) - gate: generic WCAG 2.1 AA checklist walked in review (Knowledge: accessibility; no automated audit yet).
- **Observability**, **Performance** - not concern rows (owner, 2026-09-16); their bars still bind via Knowledge: observability, performance.
- **Security / auth** (endpoint exposing or mutating data) - gate: threat-surface walked; auth decision recorded as ADR before merge.
- **Schema change** (Domain entity or Persistence configuration) - gate: migration added in `src/NetCoreAngularApp.Template.Migrations` (command: root `README.md`, `dotnet ef migrations add`; global dotnet-ef 10.0.5), Integration tier green (applies migrations).
- **Batch / background reliability** (any hosted service, scheduled job or queue consumer) - not applicable today: no hosted services or jobs; the kit's seeded gate binds when one lands.
