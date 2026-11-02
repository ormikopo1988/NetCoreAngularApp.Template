# Observability

What instrumented-for-production means here. Consulted when planning services/features (spec-to-plan), when the concern gate applies (concern-set), and at review (change-reviewer's Spec axis, the concern gates).

Generic bar: kit default (`conventions/bars/observability.md`) - on-call questions first, structured logging, RED/USE metrics, tracing, symptom alerts, the pre-launch gate. The specifics below bind over it.

## Platform specifics (fill in)

- **Log aggregator:** Application Insights + Log Analytics (`infra/core/monitor`), via OpenTelemetry/Azure Monitor in `ServiceDefaults/Extensions.cs`; locally the Aspire dashboard (OTLP).
- **Metrics + dashboards:** ASP.NET Core, HttpClient, runtime instrumentation; portal dashboard `infra/core/monitor/applicationinsights-dashboard.bicep`.
- **Tracing backend:** Application Insights (prod), Aspire dashboard (local).
- **Correlation:** `Activity.Current.Id` returned as `traceId` in every ProblemDetails; each log site uses a `LogEventId` constant (`Domain/Constants/LogEventId.cs`), echoed as `eventId` - new log sites add a constant; message templates are structured (`{LocationQuery}`).
- **Alert channels + runbook home:** no alert channel yet - target state; gap owned by Orestis-Ierotheos Meikopoulos, recorded 2026-11-02.
- **House deviations from the generic bar:** gap (2026-11-02, same owner): `/health` and `/alive` map in Development only, but `infra/services/api.bicep` points the App Service health probe at `/health` - in production it likely hits the SPA fallback (200) and never sees the DB. Pre-launch gate is target state until fixed.
