# Cross-cutting concern set

The production-readiness concerns large/regulated work must address explicitly (the spec's/analysis's concerns table; change-reviewer re-checks each concern's verification gate before merge). State here whether small work answers the table too (`every row answered - "not touched: <why>" is valid` or `large / regulated only`); absent -> large / regulated only.

Large / regulated only; nothing is regulated here.

- **External dependency failure** (new or changed outbound call) - gate: integration tests drive the fake's failure and no-match paths and assert the fallback, mirror `Application.Tests.Integration/WeatherForecasts/Services/WeatherForecastServiceTests.cs`.
- **Schema change** - gate: a migration in the Migrations project, Integration tier green.

Seeded examples (keep, adapt, or waive per platform):

- **Accessibility** (any user-facing change) - gate: the accessibility bar (Knowledge: accessibility) passes via the declared audit tooling.
- **Observability** (new service/endpoint/worker) - gate: the observability pre-launch gate (Knowledge: observability) holds - logs flowing, RED visible, request traceable; the alert half is a recorded gap (no channel yet).
- **Performance** (hot-path or user-facing change) - gate: within the budgets Knowledge (performance) declares, measured with the declared tooling.
- **Batch / background reliability** - Not applicable: no hosted service or job (ADR 0001); the first one revives the kit gate.
