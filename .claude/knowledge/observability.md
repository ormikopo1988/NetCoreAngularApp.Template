# Observability

What instrumented-for-production means here.

Generic bar: kit default (`conventions/bars/observability.md`) - on-call questions first, structured logging, RED/USE metrics, tracing, symptom alerts, the pre-launch gate. The specifics below bind over it.

## Platform specifics (fill in)

- **Log aggregator:** OpenTelemetry logs -> Application Insights / Log Analytics (`infra/core/monitor`) when `APPLICATIONINSIGHTS_CONNECTION_STRING` set; Aspire dashboard locally (`ServiceDefaults/Extensions.cs`). Structured `ILogger` templates with a `Domain/Constants/LogEventId.cs` id per failure.
- **Metrics + dashboards:** OTel ASP.NET Core, HttpClient, runtime metrics; `infra/core/monitor/applicationinsights-dashboard.bicep`.
- **Tracing backend:** Application Insights (Azure Monitor exporter) or OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` set.
- **Correlation:** `Activity.Current.Id` returned as `traceId` in every ProblemDetails; join on operation id in App Insights.
- **Alert channels + runbook home:** no alert rules or runbooks yet - target; owner Orestis-Ierotheos Meikopoulos; close before any real deployment.
- **Sensor:** none.
- **House deviations from the generic bar:** health endpoints mapped in Development only, so no production liveness probe (target).
