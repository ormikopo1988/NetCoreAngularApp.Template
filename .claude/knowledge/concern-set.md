# Cross-cutting concern set

Production-readiness concerns work must address explicitly. Scope: **large only** - small work skips the table.

- **Accessibility** (user-facing change) - gate: generic WCAG 2.1 AA checklist walked in review (Knowledge: accessibility; no automated audit yet).
- **Observability** (new endpoint/service) - gate: structured log with a new `LogEventId` per failure path, ProblemDetails carries `traceId`; alerts pending (Knowledge: observability).
- **Performance** (client bundle or list endpoint) - gate: `npm run build` within `angular.json` budgets; list endpoints paginated.
- **Security / auth** (endpoint exposing or mutating data) - gate: threat-surface walked; auth decision recorded as ADR before merge.
- **Schema change** (Domain entity or Persistence configuration) - gate: migration added in `src/NetCoreAngularApp.Template.Migrations`, Integration tier green (applies migrations).
- **Batch / background reliability:** Not applicable: no hosted services or jobs.
